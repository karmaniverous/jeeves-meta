/**
 * Tests for POST /seed: what was asked for is saved, and an existing meta is
 * not replaced.
 *
 * @module routes/seed.test
 */

import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, makeTestDeps } from './__testUtils.js';

const testRoot = join(tmpdir(), `jeeves-meta-seed-${Date.now().toString()}`);

describe('POST /seed', () => {
  let app: FastifyInstance;
  let ownerDir: string;

  beforeEach(async () => {
    app = createTestApp(makeTestDeps({ config: { depthWeight: 1 } }));
    await app.ready();
    ownerDir = join(testRoot, `owner-${Date.now().toString()}`);
  });

  afterEach(async () => {
    await app.close();
    rmSync(testRoot, { recursive: true, force: true });
  });

  it(
    'writes crossRefs and steer to meta.json',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A new meta is saved without its steer or cross-references, with a reply that says it worked.',
      },
    },
    async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/seed',
        payload: { path: ownerDir, crossRefs: ['j:/path/a'], steer: 'why' },
      });

      expect(res.statusCode).toBe(201);
      const metaJsonPath = join(ownerDir, '.meta', 'meta.json');
      const meta = JSON.parse(readFileSync(metaJsonPath, 'utf8')) as Record<
        string,
        unknown
      >;
      expect(meta).toMatchObject({ _crossRefs: ['j:/path/a'], _steer: 'why' });
    },
  );

  it(
    'returns 409 when .meta already exists',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'Seeding a folder that already has a meta replaces it with an empty one.',
      },
    },
    async () => {
      // Seed once
      await app.inject({
        method: 'POST',
        url: '/seed',
        payload: { path: ownerDir, steer: 'first' },
      });
      const metaJsonPath = join(ownerDir, '.meta', 'meta.json');
      const seeded = readFileSync(metaJsonPath, 'utf8');

      // Seed again — should conflict
      const res = await app.inject({
        method: 'POST',
        url: '/seed',
        payload: { path: ownerDir },
      });
      expect(res.statusCode).toBe(409);
      expect(readFileSync(metaJsonPath, 'utf8')).toBe(seeded);
    },
  );
});
