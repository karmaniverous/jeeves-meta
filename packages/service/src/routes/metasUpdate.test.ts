/**
 * Tests for PATCH /metas/:path: what it changes is saved, and nothing else
 * is lost.
 *
 * @module routes/metasUpdate.test
 */

import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const root = join(
  tmpdir(),
  `jeeves-meta-metas-update-${Date.now().toString()}`,
);

function createMeta(
  ownerDir: string,
  meta: Record<string, unknown> = {},
): { metaJsonPath: string; metaDir: string } {
  const metaJsonPath = createTestMeta(ownerDir, meta);
  const metaDir = join(ownerDir, '.meta');
  return { metaJsonPath, metaDir };
}

function readMeta(metaDir: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(metaDir, 'meta.json'), 'utf8')) as Record<
    string,
    unknown
  >;
}

describe('PATCH /metas/:path', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'switches a meta off and removes its steer',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'A change such as switching a meta off is answered with success but not saved, so it is rebuilt as before.',
      },
    },
    async () => {
      const owner = join(root, 'disableMe');
      const { metaJsonPath, metaDir } = createMeta(owner, { _steer: 'old' });

      const watcher = makeTestWatcher([metaJsonPath]);
      const deps = makeTestDeps({
        watcher: watcher,
      });
      app = createTestApp(deps);
      await app.ready();

      const encoded = encodeURIComponent(normalizePath(owner));
      const res = await app.inject({
        method: 'PATCH',
        url: `/metas/${encoded}`,
        payload: { _disabled: true, _steer: null },
      });

      expect(res.statusCode).toBe(200);
      expect(readMeta(metaDir)._disabled).toBe(true);
      expect(readMeta(metaDir)).not.toHaveProperty('_steer');
    },
  );

  it(
    'updates _steer and keeps _content',
    {
      meta: {
        harm: 'data-loss',
        catches: 'A change to one setting of a meta drops its content.',
      },
    },
    async () => {
      const owner = join(root, 'steerMe');
      const { metaJsonPath, metaDir } = createMeta(owner, { _content: 'kept' });
      const watcher = makeTestWatcher([metaJsonPath]);
      const deps = makeTestDeps({
        watcher: watcher,
      });
      app = createTestApp(deps);
      await app.ready();

      const encoded = encodeURIComponent(normalizePath(owner));
      const res = await app.inject({
        method: 'PATCH',
        url: `/metas/${encoded}`,
        payload: { _steer: 'Focus on API shape' },
      });

      expect(res.statusCode).toBe(200);
      expect(readMeta(metaDir)).toMatchObject({
        _steer: 'Focus on API shape',
        _content: 'kept',
      });
    },
  );
});
