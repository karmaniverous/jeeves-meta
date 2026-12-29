/**
 * Tests for what POST /synthesize picks: never a disabled meta by itself, and
 * one that changed even if it is marked fresh.
 *
 * @module routes/synthesize.test
 */

import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import { makeTestLogger } from '../test/spyLogger.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const synthRoot = join(
  tmpdir(),
  `jeeves-meta-synthesize-${Date.now().toString()}`,
);

describe('POST /synthesize', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
    rmSync(synthRoot, { recursive: true, force: true });
  });

  it(
    'skips disabled metas during auto-select but honors explicit path',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'A trigger without a path rebuilds a meta that was switched off.',
      },
    },
    async () => {
      const ownerStale = join(synthRoot, 'disabled-stale');
      const metaJsonPath = createTestMeta(ownerStale, {
        _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        _generatedAt: new Date(Date.now() - 86400_000).toISOString(),
        _disabled: true,
      });
      const watcher = makeTestWatcher([metaJsonPath]);
      const logger = makeTestLogger();
      const queue = new SynthesisQueue(logger);

      const deps = makeTestDeps({
        queue,
        watcher: watcher,
      });
      app = createTestApp(deps);
      await app.ready();

      // Auto-select: disabled meta must be skipped.
      const resAuto = await app.inject({
        method: 'POST',
        url: '/synthesize',
        payload: {},
      });
      expect(resAuto.statusCode).toBe(200);
      const bodyAuto = resAuto.json<{ status: string }>();
      expect(bodyAuto.status).toBe('skipped');
      expect(queue.depth).toBe(0);

      // Explicit path: manual trigger still works on disabled metas.
      const resExplicit = await app.inject({
        method: 'POST',
        url: '/synthesize',
        payload: { path: ownerStale },
      });
      expect(resExplicit.statusCode).toBe(202);
      const bodyExplicit = resExplicit.json<{ status: string; path: string }>();
      expect(bodyExplicit.status).toBe('queued');
      expect(bodyExplicit.path).toContain('disabled-stale');
      expect(queue.items).toHaveLength(1);
    },
  );

  it(
    'recomputes invalidation instead of trusting cached _phaseState (#160)',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A manual trigger after a change answers that there is nothing to do, and the change is never built.',
      },
    },
    async () => {
      // Create a meta that looks fully fresh in _phaseState but has a stale
      // structure hash (simulating new files added to scope).
      const owner = join(synthRoot, 'stale-hash');
      createTestMeta(owner, {
        _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
        _content: '# Old synthesis',
        _builder: 'Old brief',
        _feedback: 'Old feedback',
        _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
        _structureHash: 'outdated-hash-value',
        _phaseState: {
          architect: 'fresh',
          builder: 'fresh',
          critic: 'fresh',
        },
      });

      // The watcher returns a file list that will produce a DIFFERENT structure
      // hash than the one stored in meta.json.
      const metaDir = join(owner, '.meta');
      const watcher = makeTestWatcher([
        join(metaDir, 'meta.json').replace(/\\/g, '/'),
        join(owner, 'new-file.md').replace(/\\/g, '/'),
      ]);
      const logger = makeTestLogger();
      const queue = new SynthesisQueue(logger);

      const deps = makeTestDeps({ queue, watcher });
      app = createTestApp(deps);
      await app.ready();

      const res = await app.inject({
        method: 'POST',
        url: '/synthesize',
        payload: { path: owner },
      });

      // Queued, not skipped: detection finds the structure hash changed.
      expect(res.statusCode).toBe(202);
      const body = res.json<{ status: string; owedPhase: string | null }>();
      expect(body.status).toBe('queued');
      expect(body.owedPhase).toBe('architect');
      expect(queue.items).toHaveLength(1);
    },
  );
});
