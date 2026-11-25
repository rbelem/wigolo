import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// `wigolo mcp` loads src/cli/mcp.ts, so a package that module reaches through
// static imports must load before the MCP server can answer. The interactive
// prompt library is only needed by commands that ask questions; a missing or
// damaged copy must not stop the server from starting. This walks the static
// import graph from the entry and from the mcp command module.

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../../src');
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

function staticImports(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(STATIC_IMPORT)].map((m) => m[1]);
}

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  for (const candidate of [base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), base]) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function packagesReachedFrom(entry: string): Set<string> {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const queue = [entry];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of staticImports(file)) {
      if (spec.startsWith('.')) {
        const next = resolveLocal(file, spec);
        if (next) queue.push(next);
      } else {
        packages.add(spec);
      }
    }
  }
  return packages;
}

describe('entry point static imports', () => {
  it('does not load the interactive prompt library at startup', () => {
    const packages = new Set([
      ...packagesReachedFrom(join(SRC, 'index.ts')),
      ...packagesReachedFrom(join(SRC, 'cli', 'mcp.ts')),
    ]);
    // Control: the walk genuinely reaches packages loaded eagerly: the proxy
    // dispatcher's undici from the entry and/or the MCP SDK the server module
    // statically imports. Command modules and the prompt library are dynamic
    // imports in the lazy CLI graph (see the lazy-import guard), so inquirer
    // must be absent from both walks.
    expect(packages.has('undici') || [...packages].some((p) => p.startsWith('@modelcontextprotocol/'))).toBe(true);
    expect([...packages].filter((p) => p.startsWith('@inquirer/'))).toEqual([]);
  });
});
