/**
 * @module packaging.test
 * What the SDK ships and pulls in (Decisions 186, 210): runtime dependencies are exactly jeeves (a caret range on its minor, as core declares it) and meta-core, sources import only jeeves' catalog sub-path, never Fastify or zod-openapi.
 */

import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

interface Pkg {
  name: string;
  version: string;
  engines: { node: string };
  dependencies: Record<string, string>;
  files: string[];
}

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');
const pkg = JSON.parse(read('../package.json')) as Pkg;
const core = JSON.parse(read('../../core/package.json')) as Pkg;

const sources = readdirSync(new URL('.', import.meta.url)).filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
);
const imports = sources.flatMap((f) =>
  [...read(`./${f}`).matchAll(/from '([^'.][^']*)'/g)].map((m) => m[1]),
);

describe('packaging', () => {
  it('depends on jeeves (by caret range, as core does) and meta-core only', () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual([
      '@karmaniverous/jeeves',
      '@karmaniverous/jeeves-meta-core',
    ]);
    expect(pkg.dependencies['@karmaniverous/jeeves']).toMatch(
      /^\^0\.\d+\.\d+$/,
    );
    expect(pkg.dependencies['@karmaniverous/jeeves']).toBe(
      core.dependencies['@karmaniverous/jeeves'],
    );
  });

  it('imports neither Fastify nor zod-openapi, and jeeves only via /catalog', () => {
    expect(new Set(imports)).toEqual(
      new Set([
        '@karmaniverous/jeeves/catalog',
        '@karmaniverous/jeeves-meta-core',
      ]),
    );
  });

  it('ships dist only, for Node 24.22.2 or later', () => {
    expect(pkg.files).toEqual(['dist']);
    expect(pkg.engines.node).toBe('>=24.22.2');
  });
});
