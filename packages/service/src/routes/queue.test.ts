/**
 * Tests for the routes that stop work: clearing the queue and aborting the
 * running rebuild.
 *
 * @module routes/queue.test
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { createTestApp, makeTestDeps } from './__testUtils.js';

describe('queue routes', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
  });

  it(
    'POST /queue/clear removes pending entries',
    {
      meta: {
        harm: 'unwanted-run',
        catches: 'Metas still run after the queue was cleared.',
      },
    },
    async () => {
      const queue = new SynthesisQueue(makeTestLogger());
      queue.enqueue('/meta/a');
      queue.enqueue('/meta/b');

      app = createTestApp(makeTestDeps({ queue }));
      await app.ready();

      const res = await app.inject({ method: 'POST', url: '/queue/clear' });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ cleared: 2 });
      expect(queue.items).toHaveLength(0);
    },
  );

  it(
    'POST /synthesize/abort sets the sequence flag and aborts the executor, writing nothing',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'POST /synthesize/abort answers aborted but the rebuild goes on, or every later one is aborted too.',
      },
    },
    async () => {
      const root = join(tmpdir(), `jeeves-meta-queue-${Date.now().toString()}`);
      const ownerDir = join(root, 'owner');
      const metaDir = join(ownerDir, '.meta');
      mkdirSync(metaDir, { recursive: true });
      const meta = JSON.stringify({
        _phaseState: {
          architect: 'fresh',
          builder: 'running',
          critic: 'stale',
        },
      });
      writeFileSync(join(metaDir, 'meta.json'), meta);
      writeFileSync(
        join(metaDir, '.lock'),
        JSON.stringify({ _lockPid: process.pid, _lockStartedAt: new Date() }),
      );

      const queue = new SynthesisQueue(makeTestLogger());
      const signal = queue.beginSequence();
      queue.setCurrentPhase(ownerDir, 'builder');
      const abort = vi.fn();

      app = createTestApp(makeTestDeps({ queue, executor: { abort } }));
      await app.ready();

      const res = await app.inject({
        method: 'POST',
        url: '/synthesize/abort',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        status: 'aborted',
        path: ownerDir,
        phase: 'builder',
      });
      expect(signal.aborted).toBe(true);
      expect(abort).toHaveBeenCalledTimes(1);
      // The next rebuild isn't aborted as well.
      expect(queue.beginSequence().aborted).toBe(false);
      // The runner records the aborted phase and keeps its lock (273(e)).
      expect(readFileSync(join(metaDir, 'meta.json'), 'utf8')).toBe(meta);
      expect(existsSync(join(metaDir, '.lock'))).toBe(true);

      rmSync(root, { recursive: true, force: true });
    },
  );
});
