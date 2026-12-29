/**
 * Tests for the scheduler's tick over real metas on disk: what is owed is
 * queued, a quiet corpus doesn't slow the ticks without limit, and a watcher
 * that is down breaks nothing.
 *
 * @module scheduler/schedulerTick.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { MetaCache } from '../cache.js';
import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import { SynthesisQueue } from '../queue/index.js';
import { createTestMeta, makeTestWatcher } from '../routes/__testUtils.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { makeTestConfig } from '../test/testConfig.js';
import { Scheduler } from './index.js';

let dir: string;
let cache: MetaCache;
let queue: SynthesisQueue;
let scheduler: Scheduler;

/** Start a scheduler that ticks every second. */
function start(watcher: WatcherClient): void {
  const logger = makeTestLogger();
  cache = new MetaCache();
  queue = new SynthesisQueue(logger);
  const config = makeTestConfig({ schedule: '* * * * * *' });
  scheduler = new Scheduler(config, queue, logger, watcher, cache);
  scheduler.start();
}

/** The first meta queued, waited for on the fake clock. */
const firstQueued = () =>
  vi.waitUntil(() => queue.items.at(0), { interval: 100, timeout: 4000 });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tick-'));
  vi.useFakeTimers();
});

afterEach(() => {
  scheduler.stop();
  vi.useRealTimers();
  rmSync(dir, { recursive: true, force: true });
});

it(
  'queues the meta that owes a phase',
  {
    meta: {
      harm: 'silent-failure',
      catches: 'The tick finds a meta to rebuild but never queues it.',
    },
  },
  async () => {
    start(makeTestWatcher([createTestMeta(dir)]));
    await expect(firstQueued()).resolves.toMatchObject({
      path: normalizePath(`${dir}/.meta`),
      origin: 'scheduled',
    });
  },
);

it(
  'still looks every fourth tick after a long quiet spell',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'After a quiet spell the checks get rarer without limit, until they practically stop.',
    },
  },
  async () => {
    start(makeTestWatcher());
    const look = vi.spyOn(cache, 'get');
    await vi.advanceTimersByTimeAsync(300_000);
    look.mockClear();
    await vi.advanceTimersByTimeAsync(8_000);
    expect(look).toHaveBeenCalledTimes(2);
  },
);

it(
  'goes on after a tick that found the watcher down',
  {
    meta: {
      harm: 'outage',
      catches: 'A tick while the watcher is down crashes the service.',
    },
  },
  async () => {
    const watcher: WatcherClient = {
      ...makeTestWatcher(),
      walk: vi
        .fn<WatcherClient['walk']>()
        .mockRejectedValueOnce(new Error('watcher down'))
        .mockResolvedValue([createTestMeta(dir)]),
    };
    start(watcher);
    await expect(firstQueued()).resolves.toBeDefined();
  },
);

it(
  'passes over a skipped meta for one tick only',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A meta that a tick was told to skip once is skipped for good, so it is never rebuilt.',
    },
  },
  async () => {
    start(makeTestWatcher([createTestMeta(dir)]));
    scheduler.skipNextTick(normalizePath(`${dir}/.meta`));
    await vi.advanceTimersByTimeAsync(1000);
    expect(queue.depth).toBe(0);
    await expect(firstQueued()).resolves.toBeDefined();
  },
);

it(
  'queues a meta whose last rebuild failed',
  {
    meta: {
      harm: 'silent-failure',
      catches: 'A rebuild that failed once is never tried again.',
    },
  },
  async () => {
    const failed = createTestMeta(dir, {
      _builder: 'brief',
      _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
      _error: { step: 'builder', code: 'FAILED', message: 'x' },
    });
    start(makeTestWatcher([failed]));
    await expect(firstQueued()).resolves.toBeDefined();
  },
);
