import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { execSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

/**
 * `.d.ts` files tsup emitted, sampled BETWEEN the two build stages.
 *
 * tsc runs second and would fill these in either way, so sampling here is the
 * only way to see a `dts: true` regression in `tsup.config.ts` (tsup must stay
 * `dts: false`; declaration emit belongs to `tsc -p tsconfig.build.json`).
 */
let tsupDeclarations: string[] = [];

describe('build output (tsup)', () => {
  const sentinel = join('dist', 'worker-' + randomUUID());

  beforeAll(() => {
    mkdirSync('dist', { recursive: true });
    writeFileSync(sentinel, 'in use');
  });

  afterAll(() => rmSync(sentinel, { force: true }));

  it('preserves shared output needed by parallel server tests during a clean build', () => {
    expect(readFileSync(sentinel, 'utf8')).toBe('in use');
  });

  let root: string;
  const output = (file: string) => join(root, 'dist', file);

  beforeAll(() => {
    // A clean build must not delete the server files used by parallel end-to-end tests:
    // build in an isolated copy of the inputs, never into the shared dist/, and
    // run the two stages separately so the declarations tsup alone emits can be
    // sampled between them (the `dts: false` contract above).
    root = mkdtempSync('.build-test-');
    for (const input of ['src', 'package.json', 'tsconfig.json', 'tsconfig.build.json', 'tsup.config.ts']) {
      cpSync(input, join(root, input), { recursive: true });
    }
    const bin = (name: string) => join(process.cwd(), 'node_modules', '.bin', name);
    execSync('"' + bin('tsup') + '"', { cwd: root, stdio: 'pipe' });
    tsupDeclarations = readdirSync(join(root, 'dist')).filter((f) => f.endsWith('.d.ts'));
    execSync('"' + bin('tsc') + '" -p tsconfig.build.json', { cwd: root, stdio: 'pipe' });
  }, 120_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it('emits dist/index.js', () => {
    expect(existsSync(output('index.js'))).toBe(true);
  });

  it('tsup alone emits no declarations (dts: false)', () => {
    expect(tsupDeclarations).toEqual([]);
  });

  it('emits type declarations', () => {
    expect(existsSync(output('index.d.ts'))).toBe(true);
    expect(existsSync(output('types.d.ts'))).toBe(true);
  });

  it('emits types.js for the ./types export', () => {
    expect(existsSync(output('types.js'))).toBe(true);
  });

  it('keeps both build stages, in order (package.json build)', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8')) as {
      scripts: Record<string, string>;
    };
    const build = pkg.scripts.build;
    // tsup emits the JS; tsc emits the declarations tsup does not. Dropping
    // either stage ships a broken package, so the script is part of the contract.
    expect(build).toContain('tsup');
    expect(build).toContain('tsc');
    expect(build.indexOf('tsup')).toBeLessThan(build.indexOf('tsc'));
    expect(build).toContain('tsconfig.build.json');
  });

  it('ships zero Python (no dist/scripts or dist/python)', () => {
    // Phase 4 removed the Python reranker subprocess. The build no longer
    // copies any Python assets — its absence is the contract we assert.
    expect(existsSync(output('scripts'))).toBe(false);
    expect(existsSync(output('python'))).toBe(false);
  });

  it('produces sourcemaps', () => {
    expect(existsSync(output('index.js.map'))).toBe(true);
  });

  it('respects bin shebang', () => {
    const content = readFileSync(output('index.js'), 'utf-8');
    expect(content.startsWith('#!')).toBe(true);
  });
});