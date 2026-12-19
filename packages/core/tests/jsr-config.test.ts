/**
 * jsr-config.test.ts — the JSR manifest (deno.json) must describe the same
 * package as package.json: name, version, subpaths, npm dependency ranges,
 * and a LICENSE file next to it (JSR only publishes files inside the
 * package directory, so the repo-root LICENSE is not picked up).
 */

import { describe, test, expect } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const pkgDir = fileURLToPath(new URL('..', import.meta.url));
const rootDir = join(pkgDir, '..', '..');
const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const pkg = readJson(join(pkgDir, 'package.json'));
const jsr = readJson(join(pkgDir, 'deno.json'));

describe('deno.json (JSR manifest)', () => {
  test('name and version match package.json', () => {
    expect(jsr.name).toBe(pkg.name);
    expect(jsr.version).toBe(pkg.version);
  });

  test('exports the same subpaths as npm, each pointing at an existing source file', () => {
    expect(Object.keys(jsr.exports).sort()).toEqual(Object.keys(pkg.exports).sort());
    for (const [subpath, target] of Object.entries<string>(jsr.exports)) {
      expect(target.startsWith('./src/')).toBe(true);
      expect(existsSync(join(pkgDir, target))).toBe(true);
      // Bun's "bun" condition already points at the same source file
      expect(pkg.exports[subpath].bun).toBe(target);
    }
  });

  test('npm: imports use the same version ranges as package.json', () => {
    const deps = { ...pkg.dependencies, ...pkg.optionalDependencies };
    for (const [name, spec] of Object.entries<string>(jsr.imports ?? {})) {
      expect(spec).toBe(`npm:${name}@${deps[name]}`);
    }
  });

  test('LICENSE is shipped and matches the repository LICENSE', () => {
    expect(readFileSync(join(pkgDir, 'LICENSE'), 'utf8')).toBe(
      readFileSync(join(rootDir, 'LICENSE'), 'utf8'),
    );
    expect(jsr.publish.include).toContain('LICENSE');
  });
});
