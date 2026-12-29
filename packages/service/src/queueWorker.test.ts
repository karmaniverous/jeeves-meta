/**
 * Tests for the queue worker: a rebuild that fails is reported to the
 * channel. Runs the real sequence on a meta on disk.
 *
 * @module queueWorker.test
 */

import { writeFileSync } from 'node:fs';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { ProgressReporter } from './progress/index.js';
import { SynthesisQueue } from './queue/index.js';
import { createSynthesizeFn } from './queueWorker.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from './test/sequenceFixture.js';
import { makeTestLogger } from './test/spyLogger.js';

let f: SequenceFixture;
const report = vi.fn<ProgressReporter['report']>();

/** Run the fixture's meta as the queue would. */
function work(): Promise<void> {
  const logger = makeTestLogger();
  return createSynthesizeFn({
    config: f.config,
    executor: { spawn: f.spawn },
    watcher: f.watcher,
    queue: new SynthesisQueue(logger),
    stats: {
      totalSyntheses: 0,
      totalTokens: 0,
      totalErrors: 0,
      lastCycleDurationMs: null,
      lastCycleAt: null,
    },
    logger,
    progress: { report },
    cache: { invalidate: vi.fn() },
    scheduler: { resetBackoff: vi.fn(), skipNextTick: vi.fn() },
  })({ path: f.metaPath, origin: 'scheduled', enqueuedAt: '' });
}

beforeEach(() => {
  report.mockReset();
  f = makeSequenceFixture();
});

afterEach(() => {
  f.cleanup();
});

it(
  'reports a failed phase',
  {
    meta: {
      harm: 'silent-failure',
      catches: 'A failed rebuild is not reported to the channel.',
    },
  },
  async () => {
    f.spawn.mockRejectedValue(new Error('boom'));
    await work();
    expect(report).toHaveBeenCalledWith({
      type: 'error',
      path: f.owner,
      phase: 'architect',
      error: 'boom',
    });
  },
);

it(
  'reports and rethrows a sequence that throws',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A rebuild that breaks off with an error is not reported to the channel.',
    },
  },
  async () => {
    writeFileSync(`${f.metaPath}/meta.json`, 'not json');
    await expect(work()).rejects.toThrow();
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'error', path: f.owner }),
    );
  },
);
