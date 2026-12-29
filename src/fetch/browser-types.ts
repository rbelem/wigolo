import type { BrowserType } from '../types.js';

const VALID_BROWSER_TYPES: ReadonlySet<string> = new Set(['chromium', 'firefox', 'webkit', 'blood-browser', 'kitesurf']);

const DEFAULT_BROWSER_TYPES: BrowserType[] = ['blood-browser'];

const DEPRECATED_BROWSER_TYPE_ALIASES: Readonly<Record<string, string>> = {
  blood: 'blood-browser',
};

function warn(msg: string, data: Record<string, unknown>): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level: 'warn', msg, module: 'fetch', data });
  process.stderr.write(line + '\n');
}

export function parseBrowserTypes(input: string | undefined | null): BrowserType[] {
  if (!input || typeof input !== 'string') {
    return [...DEFAULT_BROWSER_TYPES];
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return [...DEFAULT_BROWSER_TYPES];
  }

  const parts = trimmed
    .split(',')
    .map(s => s.trim())
    .filter(s => s.length > 0);

  if (parts.length === 0) {
    return [...DEFAULT_BROWSER_TYPES];
  }

  const seen = new Set<string>();
  const valid: BrowserType[] = [];
  const invalid: string[] = [];
  let sawDeprecatedAlias = false;

  for (const part of parts) {
    const canonical = DEPRECATED_BROWSER_TYPE_ALIASES[part] ?? part;
    if (canonical !== part) {
      sawDeprecatedAlias = true;
    }
    if (!VALID_BROWSER_TYPES.has(canonical)) {
      invalid.push(part);
      continue;
    }
    if (seen.has(canonical)) {
      continue;
    }
    seen.add(canonical);
    valid.push(canonical as BrowserType);
  }

  if (sawDeprecatedAlias) {
    warn('deprecated alias "blood" for "blood-browser"; use "blood-browser" instead', { alias: 'blood', canonical: 'blood-browser', valid: [...valid] });
  }

  if (invalid.length > 0) {
    warn('ignored invalid browser types', { invalid, valid: [...valid] });
  }

  if (valid.length === 0) {
    warn('no valid browser types found, falling back to blood-browser (default)', { input });
    return [...DEFAULT_BROWSER_TYPES];
  }

  return valid;
}
