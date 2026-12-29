import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { resetConfig } from '../../../src/config.js';
import { resetPersistedConfig } from '../../../src/persisted-config.js';
import {
  launchBloodwrightBlood,
  resolveBloodExecutablePath,
  _setBloodwrightLauncherForTests,
} from '../../../src/fetch/bloodwright-launch.js';
import type { BloodwrightChromiumLike } from '../../../src/fetch/bloodwright-launch.js';

// Direct tests for resolveBloodExecutablePath / launchBloodwrightBlood's
// null-path. Hermetic by construction: getConfig() is cached, so every case
// sets env first and then calls resetConfig() (which also resets the
// persisted-config cache); WIGOLO_CONFIG_PATH points at an empty temp file
// so a real ~/.wigolo/config.json bloodBrowserPath can never leak in
// (mirrors tests/unit/config.test.ts). PATH is replaced wholesale per case
// and the whole env object is restored in afterEach.
describe('resolveBloodExecutablePath', () => {
  const originalEnv = process.env;
  let tmpConfigDir: string;
  let tmpDirs: string[];

  const mkTmpDir = (prefix: string): string => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tmpDirs.push(dir);
    return dir;
  };

  const writeBloodBrowser = (dir: string): string => {
    const path = join(dir, 'blood-browser');
    writeFileSync(path, '');
    return path;
  };

  beforeEach(() => {
    process.env = { ...originalEnv };
    tmpDirs = [];
    // Hermetic isolation: persisted settings fall back in when env is unset
    // (envStr in src/config.ts), so point the persisted path at an empty
    // temp dir instead of the real ~/.wigolo/config.json.
    tmpConfigDir = mkdtempSync(join(tmpdir(), 'wigolo-blood-launch-test-'));
    process.env.WIGOLO_CONFIG_PATH = join(tmpConfigDir, 'config.json');
    delete process.env.WIGOLO_BLOOD_BROWSER_PATH;
    resetPersistedConfig();
    resetConfig();
  });

  afterEach(() => {
    _setBloodwrightLauncherForTests(undefined);
    process.env = originalEnv;
    rmSync(tmpConfigDir, { recursive: true, force: true });
    for (const dir of tmpDirs) rmSync(dir, { recursive: true, force: true });
    tmpDirs = [];
    // Drop our temp-path cache entries so later test files start clean.
    resetPersistedConfig();
    resetConfig();
  });

  it('configured valid file wins (over a PATH hit)', () => {
    const configuredDir = mkTmpDir('wigolo-blood-configured-');
    const configuredPath = writeBloodBrowser(configuredDir);
    const pathDir = mkTmpDir('wigolo-blood-path-');
    writeBloodBrowser(pathDir);

    process.env.WIGOLO_BLOOD_BROWSER_PATH = configuredPath;
    process.env.PATH = pathDir;
    resetConfig();

    expect(resolveBloodExecutablePath()).toBe(configuredPath);
  });

  it('configured missing path resolves null with no PATH fallthrough', () => {
    const pathDir = mkTmpDir('wigolo-blood-path-');
    const onPath = writeBloodBrowser(pathDir);
    const missingPath = join(mkTmpDir('wigolo-blood-missing-'), 'blood-browser');

    process.env.WIGOLO_BLOOD_BROWSER_PATH = missingPath;
    process.env.PATH = pathDir;
    resetConfig();

    // The PATH candidate really exists, so a fallthrough would return it;
    // a configured-but-missing path must short-circuit to null instead.
    expect(existsSync(onPath)).toBe(true);
    expect(existsSync(missingPath)).toBe(false);
    expect(resolveBloodExecutablePath()).toBeNull();
  });

  it('config unset: PATH scan resolves the blood-browser file on PATH', () => {
    const pathDir = mkTmpDir('wigolo-blood-path-');
    const onPath = writeBloodBrowser(pathDir);

    delete process.env.WIGOLO_BLOOD_BROWSER_PATH;
    process.env.PATH = [mkTmpDir('wigolo-blood-empty-'), pathDir].join(delimiter);
    resetConfig();

    expect(resolveBloodExecutablePath()).toBe(onPath);
  });

  it('config unset and no blood-browser on PATH resolves null', () => {
    delete process.env.WIGOLO_BLOOD_BROWSER_PATH;
    process.env.PATH = mkTmpDir('wigolo-blood-empty-');
    resetConfig();

    expect(resolveBloodExecutablePath()).toBeNull();
  });

  describe('launchBloodwrightBlood null-path', () => {
    // Hermetic via _setBloodwrightLauncherForTests: the override bypasses
    // the real dynamic import, so the fake launcher is returned verbatim
    // and launchBloodwrightBlood only depends on executable resolution.
    const fakeLauncher = () => {
      const launch = vi.fn().mockRejectedValue(new Error('launch must not be called'));
      const launcher = { launch } as unknown as BloodwrightChromiumLike;
      return { launch, launcher };
    };

    it('returns null and never launches when the configured path is missing (no PATH fallthrough)', async () => {
      const { launch, launcher } = fakeLauncher();
      _setBloodwrightLauncherForTests(launcher);

      const pathDir = mkTmpDir('wigolo-blood-path-');
      writeBloodBrowser(pathDir);
      process.env.WIGOLO_BLOOD_BROWSER_PATH = join(
        mkTmpDir('wigolo-blood-missing-'),
        'blood-browser',
      );
      process.env.PATH = pathDir;
      resetConfig();

      await expect(launchBloodwrightBlood()).resolves.toBeNull();
      expect(launch).not.toHaveBeenCalled();
    });

    it('returns null and never launches when no executable resolves', async () => {
      const { launch, launcher } = fakeLauncher();
      _setBloodwrightLauncherForTests(launcher);

      delete process.env.WIGOLO_BLOOD_BROWSER_PATH;
      process.env.PATH = mkTmpDir('wigolo-blood-empty-');
      resetConfig();

      await expect(launchBloodwrightBlood()).resolves.toBeNull();
      expect(launch).not.toHaveBeenCalled();
    });
  });
});
