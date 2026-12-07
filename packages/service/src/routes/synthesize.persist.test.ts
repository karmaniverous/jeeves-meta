/**
 * What `POST /synthesize` saves for a targeted meta: the detected phase
 * state, not the auto-retried one (Decisions 253, 258). The retry is the
 * owed-phase rule's, applied on every read.
 *
 * @module routes/synthesize.persist.test
 */

import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestLogger,
  makeTestWatcher,
} from './__testUtils.js';

const root = join(
  tmpdir(),
  `jeeves-meta-synth-persist-${Date.now().toString()}`,
);

describe('POST /synthesize saves the detected phase state', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps a failed builder failed, with its error', async () => {
    const owner = join(root, 'failed-builder');
    const error = {
      step: 'builder',
      code: 'TIMEOUT',
      message: 'timed out',
    } as const;
    createTestMeta(owner, {
      _content: '# Synthesis',
      _builder: 'Brief',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
      _structureHash: computeStructureHash([]),
      _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      _error: error,
    });
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    app = createTestApp(makeTestDeps({ queue, watcher: makeTestWatcher([]) }));
    await app.ready();

    const res = await app.inject({
      method: 'POST',
      url: '/synthesize',
      payload: { path: owner },
    });

    expect(res.json<{ owedPhase: string }>().owedPhase).toBe('builder');
    const saved = JSON.parse(
      readFileSync(join(owner, '.meta', 'meta.json'), 'utf8'),
    ) as MetaJson;
    expect(saved._phaseState).toEqual({
      architect: 'fresh',
      builder: 'failed',
      critic: 'stale',
    });
    expect(saved._error).toEqual(error);
  });
});
