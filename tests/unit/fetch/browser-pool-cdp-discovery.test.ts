import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetConfig } from '../../../src/config.js';

// Shared mock state (following browser-pool.cdp-direct.test.ts): how the CDP
// attach was invoked and which browser stub it returned, so a test can assert
// WHICH endpoint was used and whether that browser was later closed.
interface State {
  launchCalls: number;
  connectCalls: Array<{ endpoint: unknown; opts: unknown }>;
  cdpBrowsers: Array<ReturnType<typeof makeBrowser>>;
}

const state: State = {
  launchCalls: 0,
  connectCalls: [],
  cdpBrowsers: [],
};

// Bloodwright spawn mock state: how often the pool asked the launch module to
// spawn, and the exact opts the fake Bloodwright launcher received. The mock
// below wraps the real launchBloodwrightBlood (counting pool-level calls);
// behavior is driven through the module's _setBloodwrightLauncherForTests
// override so the real {engine, executablePath, timeout} opts are recorded.
const bwState = { calls: 0, launchOpts: [] as Array<Record<string, unknown>> };

// A real (empty) file so resolveBloodExecutablePath's stat check passes when
// WIGOLO_BLOOD_BROWSER_PATH points at it.
const bloodBinDir = mkdtempSync(join(tmpdir(), 'wigolo-bw-discovery-'));
const bloodBinPath = join(bloodBinDir, 'blood-browser');
writeFileSync(bloodBinPath, '');

function makePage() {
  return {
    goto: vi.fn().mockResolvedValue({
      status: () => 200,
      url: () => 'https://example.com',
      headers: () => ({ 'content-type': 'text/html' }),
    }),
    waitForLoadState: vi.fn().mockResolvedValue(undefined),
    waitForFunction: vi.fn().mockResolvedValue(undefined),
    evaluate: vi.fn().mockImplementation((src: string) =>
      typeof src === 'string' && src.includes('hasContent')
        ? Promise.resolve({ hasContent: true, hasSpaRoot: false, nearEmpty: false })
        : Promise.resolve({ textLen: 1000, nodes: 8 })),
    content: vi.fn().mockResolvedValue('<html><body>local-tier</body></html>'),
    screenshot: vi.fn().mockResolvedValue(Buffer.from('x')),
    setExtraHTTPHeaders: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function makeContext() {
  return {
    addInitScript: vi.fn().mockResolvedValue(undefined),
    addCookies: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    newPage: vi.fn().mockResolvedValue(makePage()),
    cookies: vi.fn().mockResolvedValue([]),
  };
}

function makeBrowser() {
  return {
    version: vi.fn().mockReturnValue('142.0.7444.0'),
    contexts: vi.fn().mockReturnValue([]),
    newContext: vi.fn().mockResolvedValue(makeContext()),
    close: vi.fn().mockResolvedValue(undefined),
  };
}

function fakeBloodwrightLauncher(returnBrowser: ReturnType<typeof makeBrowser>) {
  return {
    launch: vi.fn().mockImplementation((opts: Record<string, unknown>) => {
      bwState.launchOpts.push(opts);
      return Promise.resolve(returnBrowser);
    }),
  } as unknown as import('../../../src/fetch/bloodwright-launch.js').BloodwrightChromiumLike;
}

vi.mock('playwright', () => {
  const engine = (name: string) => ({
    launch: vi.fn().mockImplementation((opts: Record<string, unknown> = {}) => {
      void name;
      void opts;
      state.launchCalls += 1;
      return Promise.resolve(makeBrowser());
    }),
    connectOverCDP: vi.fn().mockImplementation((endpoint: string, opts?: unknown) => {
      state.connectCalls.push({ endpoint, opts });
      const browser = makeBrowser();
      state.cdpBrowsers.push(browser);
      return Promise.resolve(browser);
    }),
  });
  return { chromium: engine('chromium'), firefox: engine('firefox'), webkit: engine('webkit') };
});

vi.mock('../../../src/fetch/cdp-direct.js', () => ({
  cdpDirectFetch: vi.fn().mockResolvedValue(null),
}));

vi.mock('../../../src/fetch/browser-acquire.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/fetch/browser-acquire.js')>()),
  browserInstalledOnDisk: vi.fn(() => true),
}));

vi.mock('../../../src/fetch/browser-engine.js', () => ({
  getBrowserEngine: () => ({
    launchBestChromium: (attempt: (opts: { executablePath?: string }) => Promise<unknown>) =>
      attempt({ executablePath: '/fake/installed-chrome' }),
    resolveAuthenticChromiumPath: () => '/fake/installed-chrome',
    installedCandidates: () => [],
  }),
}));

vi.mock('../../../src/fetch/bloodwright-launch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../src/fetch/bloodwright-launch.js')>();
  return {
    ...actual,
    launchBloodwrightBlood: vi.fn(async () => {
      bwState.calls += 1;
      return actual.launchBloodwrightBlood();
    }),
  };
});

import { BrowserPool, resolveCdpEndpoint } from '../../../src/fetch/browser-pool.js';
import { _setBloodwrightLauncherForTests } from '../../../src/fetch/bloodwright-launch.js';
import { chromium } from 'playwright';

function resetState() {
  state.launchCalls = 0;
  state.connectCalls = [];
  state.cdpBrowsers = [];
  bwState.calls = 0;
  bwState.launchOpts = [];
  _setBloodwrightLauncherForTests(undefined);
}

function discoveryOk(webSocketDebuggerUrl: string) {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve({ webSocketDebuggerUrl }),
  };
}

const fetchMock = vi.fn();
const fetchedUrl = (call = 0) => String(fetchMock.mock.calls[call][0]);

describe('resolveCdpEndpoint: CDP discovery', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.WIGOLO_BLOOD_BROWSER_CDP_URL;
    delete process.env.WIGOLO_BLOOD_CDP_URL;
    delete process.env.WIGOLO_KITESURF_CDP_URL;
    delete process.env.WIGOLO_BROWSER_TYPES;
    delete process.env.WIGOLO_CDP_DIRECT;
    delete process.env.WIGOLO_BLOODWRIGHT_SPAWN;
    delete process.env.WIGOLO_BLOOD_BROWSER_PATH;
    resetConfig();
    resetState();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    process.env = originalEnv;
    resetConfig();
    vi.unstubAllGlobals();
  });

  it('ws passthrough: returned unchanged and no discovery fetch', async () => {
    fetchMock.mockRejectedValue(new Error('fetch must not be called'));
    const endpoint = 'ws://127.0.0.1:9223/devtools/browser/abc-uuid';
    await expect(resolveCdpEndpoint(endpoint)).resolves.toBe(endpoint);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('wss passthrough: returned unchanged and no discovery fetch', async () => {
    fetchMock.mockRejectedValue(new Error('fetch must not be called'));
    const endpoint = 'wss://cdp.example.com:443/devtools/browser/xyz';
    await expect(resolveCdpEndpoint(endpoint)).resolves.toBe(endpoint);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('http origin: GETs <origin>/json/version and returns the discovered ws URL', async () => {
    fetchMock.mockResolvedValue(discoveryOk('ws://127.0.0.1:9223/devtools/browser/uuid-1'));
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223')).resolves.toBe(
      'ws://127.0.0.1:9223/devtools/browser/uuid-1',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchedUrl()).toBe('http://127.0.0.1:9223/json/version');
  });

  it('https origin: GETs <origin>/json/version and returns the discovered wss URL', async () => {
    fetchMock.mockResolvedValue(discoveryOk('wss://cdp.example.com:8443/devtools/browser/uuid-2'));
    await expect(resolveCdpEndpoint('https://cdp.example.com:8443')).resolves.toBe(
      'wss://cdp.example.com:8443/devtools/browser/uuid-2',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchedUrl()).toBe('https://cdp.example.com:8443/json/version');
  });

  it('http input already ending in /json/version: origin is normalized (path not doubled)', async () => {
    fetchMock.mockResolvedValue(discoveryOk('ws://127.0.0.1:9223/devtools/browser/uuid-3'));
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223/json/version')).resolves.toBe(
      'ws://127.0.0.1:9223/devtools/browser/uuid-3',
    );
    expect(fetchedUrl()).toBe('http://127.0.0.1:9223/json/version');
  });

  it('invalid scheme (ftp:) rejects with the new message and makes no fetch', async () => {
    fetchMock.mockRejectedValue(new Error('fetch must not be called'));
    await expect(resolveCdpEndpoint('ftp://127.0.0.1:9223/devtools/browser/x')).rejects.toThrow(
      'WIGOLO_BLOOD_BROWSER_CDP_URL must be a ws://, wss://, http:// or https:// URL',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('discovery HTTP 500 rejects', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({}),
    });
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223')).rejects.toThrow(
      'CDP discovery failed for http://127.0.0.1:9223: HTTP 500',
    );
  });

  it('missing webSocketDebuggerUrl in the discovery body rejects', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ Browser: 'Chrome/151.0.0.0' }),
    });
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223')).rejects.toThrow(
      'CDP discovery failed for http://127.0.0.1:9223: missing webSocketDebuggerUrl',
    );
  });

  it('non-ws webSocketDebuggerUrl rejects', async () => {
    fetchMock.mockResolvedValue(discoveryOk('http://127.0.0.1:9223/devtools/browser/uuid-4'));
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223')).rejects.toThrow(
      'CDP discovery failed for http://127.0.0.1:9223: invalid webSocketDebuggerUrl',
    );
  });

  it('fetch throwing (dead origin) rejects with the fetch error', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:9223'));
    await expect(resolveCdpEndpoint('http://127.0.0.1:9223')).rejects.toThrow(
      'connect ECONNREFUSED 127.0.0.1:9223',
    );
  });

  it('http origin via the pool: the discovered ws URL is what connectOverCDP receives', async () => {
    fetchMock.mockResolvedValue(discoveryOk('ws://127.0.0.1:9223/devtools/browser/discovered-uuid'));
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'http://127.0.0.1:9223';
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    await pool.acquire();
    expect(fetchedUrl()).toBe('http://127.0.0.1:9223/json/version');
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:9223/devtools/browser/discovered-uuid');
    await pool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
  });

  // WHY: launchBloodBrowser used to return the CDP browser without storing it on
  // the type pool, so shutdown()/idle-close never closed it; the open CDP
  // websocket handle kept the CLI process alive after a successful fetch
  // (the Blood Browser hang). The fix stores the browser (typePool.browser), and
  // shutdown closes typePool.browser — this asserts both the store (a second
  // acquire reuses one connectOverCDP) and the close.
  it('hang regression (blood-browser): pool shutdown closes the stored CDP browser', async () => {
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'ws://127.0.0.1:9223/devtools/browser/hang-uuid';
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    await pool.acquire();
    await pool.acquire();
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:9223/devtools/browser/hang-uuid');
    const cdpBrowser = state.cdpBrowsers[0];
    expect(cdpBrowser.close).not.toHaveBeenCalled();
    await pool.shutdown();
    expect(cdpBrowser.close).toHaveBeenCalledTimes(1);
  });

  it('invalid scheme names WIGOLO_KITESURF_CDP_URL when passed explicitly and makes no fetch', async () => {
    fetchMock.mockRejectedValue(new Error('fetch must not be called'));
    await expect(
      resolveCdpEndpoint('ftp://127.0.0.1:8787/devtools/browser/x', 'WIGOLO_KITESURF_CDP_URL'),
    ).rejects.toThrow(
      'WIGOLO_KITESURF_CDP_URL must be a ws://, wss://, http:// or https:// URL',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('hang regression (kitesurf): pool shutdown closes the stored CDP browser', async () => {
    process.env.WIGOLO_KITESURF_CDP_URL = 'ws://127.0.0.1:8787/devtools/browser/ks-uuid';
    resetConfig();
    const pool = new BrowserPool({ browserType: 'kitesurf' });
    await pool.acquire();
    await pool.acquire();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:8787/devtools/browser/ks-uuid');
    const cdpBrowser = state.cdpBrowsers[0];
    expect(cdpBrowser.close).not.toHaveBeenCalled();
    await pool.shutdown();
    expect(cdpBrowser.close).toHaveBeenCalledTimes(1);
  });

  it('kitesurf default endpoint: no env reaches connectOverCDP as the ws default', async () => {
    resetConfig();
    const pool = new BrowserPool({ browserType: 'kitesurf' });
    await pool.acquire();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:8787/devtools/browser');
    await pool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
  });

  it('kitesurf http origin via the pool: discovery fetch, discovered ws reaches connectOverCDP', async () => {
    fetchMock.mockResolvedValue(discoveryOk('ws://127.0.0.1:8788/devtools/browser/ks-discovered'));
    process.env.WIGOLO_KITESURF_CDP_URL = 'http://127.0.0.1:8788';
    resetConfig();
    const pool = new BrowserPool({ browserType: 'kitesurf' });
    await pool.acquire();
    expect(fetchedUrl()).toBe('http://127.0.0.1:8788/json/version');
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:8788/devtools/browser/ks-discovered');
    await pool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
  });

  it('blood-browser and kitesurf endpoints are independent', async () => {
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'ws://127.0.0.1:9223/devtools/browser/blood-browser-uuid';
    process.env.WIGOLO_KITESURF_CDP_URL = 'ws://127.0.0.1:8787/devtools/browser/ks-uuid';
    resetConfig();
    const bloodBrowserPool = new BrowserPool({ browserType: 'blood-browser' });
    await bloodBrowserPool.acquire();
    const kitesurfPool = new BrowserPool({ browserType: 'kitesurf' });
    await kitesurfPool.acquire();
    expect(state.connectCalls.map((call) => call.endpoint)).toEqual([
      'ws://127.0.0.1:9223/devtools/browser/blood-browser-uuid',
      'ws://127.0.0.1:8787/devtools/browser/ks-uuid',
    ]);
    await bloodBrowserPool.shutdown();
    await kitesurfPool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
    expect(state.cdpBrowsers[1].close).toHaveBeenCalledTimes(1);
  });

  it('kitesurf connect failure falls back to Chromium launch instead of throwing', async () => {
    process.env.WIGOLO_KITESURF_CDP_URL = 'ws://127.0.0.1:8787/devtools/browser/ks-uuid';
    resetConfig();
    const connectOverCDP = vi.mocked(chromium.connectOverCDP);
    connectOverCDP.mockClear();
    connectOverCDP.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:8787'));
    const pool = new BrowserPool({ browserType: 'kitesurf' });
    const ctx = await pool.acquire();
    expect(ctx).toBeDefined();
    expect(connectOverCDP.mock.calls).toHaveLength(1);
    expect(connectOverCDP.mock.calls[0]?.[0]).toBe('ws://127.0.0.1:8787/devtools/browser/ks-uuid');
    expect(state.launchCalls).toBe(1);
    await pool.shutdown();
  });

  it('bloodwright spawn (flag on, no endpoint): BW launches once across acquires with explicit blood opts, shutdown closes the spawn', async () => {
    const spawned = makeBrowser();
    const launcher = fakeBloodwrightLauncher(spawned);
    _setBloodwrightLauncherForTests(launcher);
    process.env.WIGOLO_BLOODWRIGHT_SPAWN = 'true';
    process.env.WIGOLO_BLOOD_BROWSER_PATH = bloodBinPath;
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    const ctx1 = await pool.acquire();
    const ctx2 = await pool.acquire();
    expect(ctx1).toBeDefined();
    expect(ctx2).toBeDefined();
    // One spawn shared by both acquires (memoized launching + cached browser).
    expect(bwState.calls).toBe(1);
    expect(launcher.launch).toHaveBeenCalledTimes(1);
    expect(bwState.launchOpts).toHaveLength(1);
    const opts = bwState.launchOpts[0];
    expect(opts.engine).toBe('blood');
    expect(opts.timeout).toBe(30000);
    expect(typeof opts.executablePath).toBe('string');
    expect((opts.executablePath as string).length).toBeGreaterThan(0);
    expect(opts.executablePath).toBe(bloodBinPath);
    expect(Object.keys(opts).sort()).toEqual(['engine', 'executablePath', 'timeout']);
    expect(state.connectCalls).toHaveLength(0);
    await pool.shutdown();
    expect(spawned.close).toHaveBeenCalledTimes(1);
  });

  it('bloodwright spawn endpoint-wins: flag on + explicit blood endpoint attaches stock, BW never called', async () => {
    const spawned = makeBrowser();
    const launcher = fakeBloodwrightLauncher(spawned);
    _setBloodwrightLauncherForTests(launcher);
    process.env.WIGOLO_BLOODWRIGHT_SPAWN = 'true';
    process.env.WIGOLO_BLOOD_BROWSER_PATH = bloodBinPath;
    process.env.WIGOLO_BLOOD_BROWSER_CDP_URL = 'ws://127.0.0.1:9223/devtools/browser/blood-browser-uuid';
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    await pool.acquire();
    expect(bwState.calls).toBe(0);
    expect(launcher.launch).not.toHaveBeenCalled();
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:9223/devtools/browser/blood-browser-uuid');
    await pool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
  });

  it('bloodwright spawn unavailable (null launcher): falls through to stock attach', async () => {
    fetchMock.mockResolvedValue(discoveryOk('ws://127.0.0.1:9222/devtools/browser/default-uuid'));
    _setBloodwrightLauncherForTests(null);
    process.env.WIGOLO_BLOODWRIGHT_SPAWN = 'true';
    process.env.WIGOLO_BLOOD_BROWSER_PATH = bloodBinPath;
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    const ctx = await pool.acquire();
    expect(ctx).toBeDefined();
    expect(bwState.calls).toBe(1);
    expect(fetchedUrl()).toBe('http://127.0.0.1:9222/json/version');
    expect(state.connectCalls).toHaveLength(1);
    expect(state.connectCalls[0].endpoint).toBe('ws://127.0.0.1:9222/devtools/browser/default-uuid');
    await pool.shutdown();
    expect(state.cdpBrowsers[0].close).toHaveBeenCalledTimes(1);
  });

  it('bloodwright spawn launch rejects: falls back to Chromium launch instead of throwing', async () => {
    const failingLauncher = {
      launch: vi.fn().mockRejectedValue(new Error('blood spawn failed')),
    } as unknown as import('../../../src/fetch/bloodwright-launch.js').BloodwrightChromiumLike;
    _setBloodwrightLauncherForTests(failingLauncher);
    process.env.WIGOLO_BLOODWRIGHT_SPAWN = 'true';
    process.env.WIGOLO_BLOOD_BROWSER_PATH = bloodBinPath;
    resetConfig();
    const pool = new BrowserPool({ browserType: 'blood-browser' });
    const ctx = await pool.acquire();
    expect(ctx).toBeDefined();
    expect(bwState.calls).toBe(1);
    expect(failingLauncher.launch).toHaveBeenCalledTimes(1);
    expect(state.connectCalls).toHaveLength(0);
    expect(state.launchCalls).toBe(1);
    await pool.shutdown();
  });
});
