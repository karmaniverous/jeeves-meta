/**
 * @module packaging.test
 * What the SDK pulls in (Decisions 186, 210): its sources import only jeeves' catalog sub-path and meta-core, never Fastify or zod-openapi.
 */

import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const sources = readdirSync(new URL('.', import.meta.url)).filter(
  (f) => f.endsWith('.ts') && !f.endsWith('.test.ts'),
);
const imports = sources.flatMap((f) =>
  [...read(`./${f}`).matchAll(/from '([^'.][^']*)'/g)].map((m) => m[1]),
);

describe('packaging', () => {
  it('imports neither Fastify nor zod-openapi, and jeeves only via /catalog', () => {
    expect(new Set(imports)).toEqual(
      new Set([
        '@karmaniverous/jeeves/catalog',
        '@karmaniverous/jeeves-meta-core',
      ]),
    );
  });
});
