import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { resetConfig, getConfig } from '../../../src/config.js';
import { parseBrowserTypes } from '../../../src/fetch/browser-types.js';
import type { BrowserType } from '../../../src/types.js';

describe('config -- browserTypes', () => {
  const originalEnv = process.env;
  beforeEach(() => { process.env = { ...originalEnv }; resetConfig(); });
  afterEach(() => { process.env = originalEnv; resetConfig(); });

  it('defaults to ["blood-browser"]', () => {
    expect(getConfig().browserTypes).toEqual(['blood-browser']);
  });

  it('reads WIGOLO_BROWSER_TYPES=chromium', () => {
    process.env.WIGOLO_BROWSER_TYPES = 'chromium';
    resetConfig();
    expect(getConfig().browserTypes).toEqual(['chromium']);
  });

  it('reads WIGOLO_BROWSER_TYPES=chromium,firefox', () => {
    process.env.WIGOLO_BROWSER_TYPES = 'chromium,firefox';
    resetConfig();
    expect(getConfig().browserTypes).toEqual(['chromium', 'firefox']);
  });

  it('reads WIGOLO_BROWSER_TYPES=chromium,firefox,webkit', () => {
    process.env.WIGOLO_BROWSER_TYPES = 'chromium,firefox,webkit';
    resetConfig();
    expect(getConfig().browserTypes).toEqual(['chromium', 'firefox', 'webkit']);
  });

  it('maps the deprecated blood alias to blood-browser', () => {
    process.env.WIGOLO_BROWSER_TYPES = 'chromium,blood';
    resetConfig();
    expect(getConfig().browserTypes).toEqual(['chromium', 'blood-browser']);
  });

  it('reads WIGOLO_BROWSER_TYPES=chromium,kitesurf as distinct engines', () => {
    process.env.WIGOLO_BROWSER_TYPES = 'chromium,kitesurf';
    resetConfig();
    expect(getConfig().browserTypes).toEqual(['chromium', 'kitesurf']);
  });

  it('reads the Blood Browser CDP endpoint from WIGOLO_BLOOD_BROWSER_CDP_URL', () => {
    delete process.env.WIGOLO_BLOOD_CDP_URL;
    delete process.env.WIGOLO_KITESURF_CDP_URL;
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'ws://127.0.0.1:8799/devtools/browser';
    resetConfig();
    expect(getConfig().bloodBrowserCdpUrl).toBe('ws://127.0.0.1:8799/devtools/browser');
    expect(getConfig().kitesurfCdpUrl).toBeNull();
  });

  it('reads the deprecated WIGOLO_BLOOD_CDP_URL alias as bloodBrowserCdpUrl', () => {
    delete process.env.WIGOLO_BLOOD_BROWSER_CDP_URL;
    delete process.env.WIGOLO_KITESURF_CDP_URL;
    process.env.WIGOLO_BLOOD_CDP_URL = 'ws://127.0.0.1:8799/devtools/browser';
    resetConfig();
    expect(getConfig().bloodBrowserCdpUrl).toBe('ws://127.0.0.1:8799/devtools/browser');
    expect(getConfig().kitesurfCdpUrl).toBeNull();
  });

  it('reads the Kitesurf CDP endpoint from WIGOLO_KITESURF_CDP_URL', () => {
    delete process.env.WIGOLO_BLOOD_BROWSER_CDP_URL;
    delete process.env.WIGOLO_BLOOD_CDP_URL;
    process.env.WIGOLO_KITESURF_CDP_URL = 'ws://127.0.0.1:8799/devtools/browser';
    resetConfig();
    expect(getConfig().kitesurfCdpUrl).toBe('ws://127.0.0.1:8799/devtools/browser');
    expect(getConfig().bloodBrowserCdpUrl).toBeNull();
  });

  it('keeps Blood Browser and Kitesurf CDP endpoints independent when both are set', () => {
    delete process.env.WIGOLO_BLOOD_CDP_URL;
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'http://127.0.0.1:9222';
    process.env.WIGOLO_KITESURF_CDP_URL = 'ws://127.0.0.1:8787/devtools/browser';
    resetConfig();
    expect(getConfig().bloodBrowserCdpUrl).toBe('http://127.0.0.1:9222');
    expect(getConfig().kitesurfCdpUrl).toBe('ws://127.0.0.1:8787/devtools/browser');
  });

  it('leaves both CDP endpoints unset by default', () => {
    delete process.env.WIGOLO_BLOOD_BROWSER_CDP_URL;
    delete process.env.WIGOLO_BLOOD_CDP_URL;
    delete process.env.WIGOLO_KITESURF_CDP_URL;
    resetConfig();
    expect(getConfig().bloodBrowserCdpUrl).toBeNull();
    expect(getConfig().kitesurfCdpUrl).toBeNull();
  });
});

describe('parseBrowserTypes', () => {
  it('returns ["blood-browser"] for undefined input', () => {
    expect(parseBrowserTypes(undefined)).toEqual(['blood-browser']);
  });

  it('returns ["blood-browser"] for null input', () => {
    expect(parseBrowserTypes(null as unknown as string | undefined)).toEqual(['blood-browser']);
  });

  it('returns ["blood-browser"] for empty string', () => {
    expect(parseBrowserTypes('')).toEqual(['blood-browser']);
  });

  it('returns ["blood-browser"] for whitespace-only string', () => {
    expect(parseBrowserTypes('   ')).toEqual(['blood-browser']);
  });

  it('parses single valid type', () => {
    expect(parseBrowserTypes('firefox')).toEqual(['firefox']);
  });

  it('parses comma-separated valid types', () => {
    expect(parseBrowserTypes('chromium,firefox')).toEqual(['chromium', 'firefox']);
  });

  it('parses all three valid types', () => {
    expect(parseBrowserTypes('chromium,firefox,webkit')).toEqual(['chromium', 'firefox', 'webkit']);
  });

  it('parses all browser types', () => {
    expect(parseBrowserTypes('chromium,firefox,webkit,blood-browser,kitesurf')).toEqual([
      'chromium', 'firefox', 'webkit', 'blood-browser', 'kitesurf',
    ]);
  });

  it('parses blood-browser as a first-class browser type', () => {
    expect(parseBrowserTypes('blood-browser')).toEqual(['blood-browser']);
  });

  it('parses blood-browser alongside local browser types', () => {
    expect(parseBrowserTypes('chromium,blood-browser')).toEqual(['chromium', 'blood-browser']);
    expect(parseBrowserTypes('chromium,firefox,webkit,blood-browser')).toEqual([
      'chromium', 'firefox', 'webkit', 'blood-browser',
    ]);
  });

  it('maps deprecated blood alias to blood-browser', () => {
    expect(parseBrowserTypes('blood')).toEqual(['blood-browser']);
    expect(parseBrowserTypes('chromium,blood')).toEqual(['chromium', 'blood-browser']);
  });

  it('deduplicates blood and blood-browser after alias canonicalization', () => {
    expect(parseBrowserTypes('blood,blood-browser')).toEqual(['blood-browser']);
  });

  it('parses pure kitesurf as its own engine', () => {
    expect(parseBrowserTypes('kitesurf')).toEqual(['kitesurf']);
  });

  it('parses chromium,kitesurf as distinct engines', () => {
    expect(parseBrowserTypes('chromium,kitesurf')).toEqual(['chromium', 'kitesurf']);
  });

  it('keeps kitesurf and blood-browser as distinct engines', () => {
    expect(parseBrowserTypes('kitesurf,blood-browser')).toEqual(['kitesurf', 'blood-browser']);
    expect(parseBrowserTypes('chromium,kitesurf,blood-browser')).toEqual([
      'chromium', 'kitesurf', 'blood-browser',
    ]);
  });

  it('trims whitespace around types', () => {
    expect(parseBrowserTypes(' chromium , firefox ')).toEqual(['chromium', 'firefox']);
  });

  it('handles mixed whitespace and tabs', () => {
    expect(parseBrowserTypes('chromium\t,\tfirefox')).toEqual(['chromium', 'firefox']);
  });

  it('filters out invalid types and logs a warning', () => {
    const result = parseBrowserTypes('chromium,netscape,firefox');
    expect(result).toEqual(['chromium', 'firefox']);
  });

  it('falls back to ["blood-browser"] when all types are invalid', () => {
    const result = parseBrowserTypes('netscape,ie6,opera');
    expect(result).toEqual(['blood-browser']);
  });

  it('deduplicates repeated types', () => {
    expect(parseBrowserTypes('chromium,chromium,firefox,firefox')).toEqual(['chromium', 'firefox']);
  });

  it('is case-sensitive (uppercase is invalid)', () => {
    const result = parseBrowserTypes('Chromium,Firefox');
    expect(result).toEqual(['blood-browser']);
  });

  it('handles single invalid type by falling back to blood-browser', () => {
    const result = parseBrowserTypes('invalid');
    expect(result).toEqual(['blood-browser']);
  });

  it('rejects lightpanda — removed in SP1 — and falls back to blood-browser', () => {
    // SP1 dropped Lightpanda; the parser must no longer recognise it.
    expect(parseBrowserTypes('lightpanda')).toEqual(['blood-browser']);
  });

  it('preserves ordering of first occurrence', () => {
    expect(parseBrowserTypes('firefox,chromium,webkit')).toEqual(['firefox', 'chromium', 'webkit']);
  });

  it('handles extra commas gracefully', () => {
    expect(parseBrowserTypes(',chromium,,firefox,')).toEqual(['chromium', 'firefox']);
  });

  it('handles very long input strings', () => {
    const longInput = 'chromium,' + 'x'.repeat(10000) + ',firefox';
    expect(parseBrowserTypes(longInput)).toEqual(['chromium', 'firefox']);
  });

  it('handles unicode characters in type names (treated as invalid)', () => {
    const result = parseBrowserTypes('chromium,\u00e9,firefox');
    expect(result).toEqual(['chromium', 'firefox']);
  });
});
