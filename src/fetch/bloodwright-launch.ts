import { statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { Browser } from 'playwright';
import { getConfig } from '../config.js';
import { createLogger } from '../logger.js';

const log = createLogger('fetch');

/**
 * Optional Bloodwright Blood spawn path (flag-gated, default off).
 *
 * The module specifier is held as a `string` (not a literal) so `tsc --noEmit`
 * does not require the optional package to be installed, and the import is
 * memoized so the cost is paid at most once. `null` when the package is absent.
 */

/** The subset of the Bloodwright launcher we consume: a shaped `launch`. */
export interface BloodwrightChromiumLike {
  launch(options: Record<string, unknown>): Promise<Browser>;
}

export interface BloodwrightModuleShape {
  chromium?: BloodwrightChromiumLike;
  default?: { chromium?: BloodwrightChromiumLike };
}

// Held as a non-literal string so the compiler skips module resolution — the
// package lives in optionalDependencies and may be absent (keyless installs,
// `npm install --omit=optional`).
export const BLOODWRIGHT_MODULE_ID: string = 'bloodwright-core';

let _launcherPromise: Promise<BloodwrightChromiumLike | null> | null = null;
let _launcherCached: BloodwrightChromiumLike | null = null;
let _launcherResolved = false;

/** Test-only override: bypass the real dynamic import. */
let _testLauncherOverride: BloodwrightChromiumLike | null | undefined;
export function _setBloodwrightLauncherForTests(
  launcher: BloodwrightChromiumLike | null | undefined,
): void {
  _testLauncherOverride = launcher;
  _launcherPromise = null;
  _launcherCached = null;
  _launcherResolved = false;
}

/**
 * Resolve the optional Bloodwright launcher, or `null` when it is not
 * installed. Never throws — an absent/broken optional package resolves to
 * `null` and the caller falls back to the standard attach path. Memoized: a
 * negative result is cached too, so a missing package is probed only once.
 */
export async function loadBloodwrightLauncher(): Promise<BloodwrightChromiumLike | null> {
  if (_testLauncherOverride !== undefined) return _testLauncherOverride;
  if (_launcherResolved) return _launcherCached;
  if (_launcherPromise) return _launcherPromise;
  _launcherPromise = (async () => {
    try {
      const mod = (await import(BLOODWRIGHT_MODULE_ID)) as BloodwrightModuleShape;
      const chromium = mod.chromium ?? mod.default?.chromium;
      if (!chromium || typeof chromium.launch !== 'function') {
        log.debug('bloodwright present but missing a chromium launcher, falling back');
        _launcherCached = null;
      } else {
        _launcherCached = chromium;
        log.debug('bloodwright launcher available');
      }
    } catch {
      // Optional dep absent — silent fallback.
      _launcherCached = null;
    }
    _launcherResolved = true;
    _launcherPromise = null;
    return _launcherCached;
  })();
  return _launcherPromise;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Resolve the blood-browser executable: the configured
 * `bloodBrowserPath` (stat-checked) wins, else a `PATH` scan for a file
 * named `blood-browser`, else `null`. A configured path that is not an
 * existing file resolves to `null` (no `PATH` fallthrough).
 */
export function resolveBloodExecutablePath(): string | null {
  const configured = getConfig().bloodBrowserPath;
  if (configured) {
    if (isFile(configured)) return configured;
    log.warn('configured blood-browser executable was not found, spawn unavailable', {
      executablePath: configured,
    });
    return null;
  }
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, 'blood-browser');
    if (isFile(candidate)) return candidate;
  }
  return null;
}

/**
 * Spawn a Blood Browser through Bloodwright, or `null` when the launcher or
 * the executable is unavailable. A launch rejection propagates to the caller.
 * Exactly the explicit blood launch options — no other keys.
 */
export async function launchBloodwrightBlood(): Promise<Browser | null> {
  const launcher = await loadBloodwrightLauncher();
  if (!launcher) return null;
  const executablePath = resolveBloodExecutablePath();
  if (!executablePath) return null;
  return launcher.launch({ engine: 'blood', executablePath, timeout: 30000 });
}
