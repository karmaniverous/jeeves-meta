import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MetaCache } from '../cache.js';
import type { WatcherClient } from '../interfaces/index.js';
import { SynthesisQueue } from '../queue/index.js';
import { DEFAULT_TEMPLATE_STRINGS } from '../schema/config.js';
import { Scheduler } from './index.js';

const probe = vi.hoisted(() => vi.fn());
vi.mock('../watcher-client/index.js', () => ({ probeWatcher: probe }));

const selectNext = vi.hoisted(() =>
  vi.fn().mockResolvedValue({ winner: null, wrote: false, timedOut: false }),
);
vi.mock('./selectNext.js', () => ({ selectNext }));

function createTestLogger() {
  return {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
    fatal: vi.fn(),
    trace: vi.fn(),
    child: vi.fn(),
    level: 'info',
  } as unknown as Logger;
}

function createTestConfig() {
  return {
    watcherUrl: 'http://localhost:3456',
    gatewayUrl: 'http://127.0.0.1:18789',
    architectEvery: 10,
    depthWeight: 0.5,
    maxArchive: 20,
    maxLines: 500,
    thinking: 'low',
    skipUnchanged: true,
    metaProperty: { _meta: 'current' },
    metaArchiveProperty: { _meta: 'archive' },
    port: 1938,
    schedule: '* * * * *',
    watcherHealthIntervalMs: 60000,
    tier2ScanLimit: 50,
    logging: { level: 'info' },
    autoSeed: [],
    stagingRetries: 10,
    stagingRetryDelayMs: 250,
    previewDeltaFilesCap: 50,
    serverUrl: 'http://127.0.0.1:1934',
    templates: { ...DEFAULT_TEMPLATE_STRINGS },
    emptyBriefRetries: 3,
  };
}

function createMockWatcher() {
  return {
    registerRules: vi.fn().mockResolvedValue(undefined),
    walk: vi.fn().mockResolvedValue([]),
  } as unknown as WatcherClient;
}

describe('Scheduler', () => {
  let scheduler: Scheduler;
  let queue: SynthesisQueue;
  let logger: Logger;
  let watcher: WatcherClient;

  beforeEach(() => {
    logger = createTestLogger();
    queue = new SynthesisQueue(logger);
    watcher = createMockWatcher();
    scheduler = new Scheduler(
      createTestConfig(),
      queue,
      logger,
      watcher,
      new MetaCache(),
    );
  });

  afterEach(() => {
    scheduler.stop();
  });

  it('starts and stops cleanly', () => {
    expect(scheduler.isRunning).toBe(false);

    scheduler.start();
    expect(scheduler.isRunning).toBe(true);

    scheduler.stop();
    expect(scheduler.isRunning).toBe(false);
  });

  it('reports nextRunAt when running', () => {
    expect(scheduler.nextRunAt).toBeNull();

    scheduler.start();
    expect(scheduler.nextRunAt).toBeInstanceOf(Date);

    scheduler.stop();
    expect(scheduler.nextRunAt).toBeNull();
  });

  it('tick finds no candidates when watcher returns empty', async () => {
    scheduler.start();

    await (scheduler as unknown as { tick: () => Promise<void> }).tick();

    // Queue should remain empty since no metas discovered.
    expect(queue.depth).toBe(0);
  });

  it('updateSchedule changes the schedule', () => {
    scheduler.start();
    const firstNext = scheduler.nextRunAt;

    scheduler.updateSchedule('0 0 1 1 *');
    const secondNext = scheduler.nextRunAt;

    expect(scheduler.isRunning).toBe(true);
    expect(secondNext).not.toEqual(firstNext);
  });

  it('resetBackoff sets backoffMultiplier to 1', () => {
    scheduler.start();

    // Access private backoffMultiplier to verify initial state
    const getBackoff = () =>
      (scheduler as unknown as { backoffMultiplier: number }).backoffMultiplier;

    expect(getBackoff()).toBe(1);

    // Simulate backoff increase by calling tick with no candidates multiple times
    // Instead, directly set the private field to simulate backoff state
    (scheduler as unknown as { backoffMultiplier: number }).backoffMultiplier =
      4;
    expect(getBackoff()).toBe(4);

    scheduler.resetBackoff();
    expect(getBackoff()).toBe(1);
  });
});

describe('Scheduler watcher restart detection', () => {
  /** A scheduler whose next tick enqueues one candidate. */
  function schedulerWithCandidate() {
    const logger = createTestLogger();
    const scheduler = new Scheduler(
      createTestConfig(),
      new SynthesisQueue(logger),
      logger,
      createMockWatcher(),
      new MetaCache(),
    );
    vi.spyOn(
      scheduler as unknown as { discoverNextPhase: () => Promise<unknown> },
      'discoverNextPhase',
    ).mockResolvedValue({ path: 'j:/a', phase: 'builder', band: 2 });
    const checkAndReregister = vi.fn().mockResolvedValue(undefined);
    scheduler.setRegistrar({ checkAndReregister } as never);
    const tick = () =>
      (scheduler as unknown as { tick: () => Promise<void> }).tick();
    return { scheduler, tick, checkAndReregister };
  }

  it('probes the watcher and passes its uptime to the registrar', async () => {
    probe.mockResolvedValueOnce({ status: 'ok', uptime: 42, indexing: false });
    const { scheduler, tick, checkAndReregister } = schedulerWithCandidate();
    scheduler.start();
    await tick();
    scheduler.stop();
    expect(probe).toHaveBeenCalledWith('http://localhost:3456', 3000);
    expect(checkAndReregister).toHaveBeenCalledWith(42);
  });

  it('skips re-registration when the watcher does not answer', async () => {
    probe.mockResolvedValueOnce({ status: 'unreachable', indexing: false });
    const { scheduler, tick, checkAndReregister } = schedulerWithCandidate();
    scheduler.start();
    await tick();
    scheduler.stop();
    expect(checkAndReregister).not.toHaveBeenCalled();
  });
});

describe('Scheduler selection', () => {
  /** A scheduler over an empty corpus; selection is mocked. */
  function emptyCorpus() {
    const logger = createTestLogger();
    const queue = new SynthesisQueue(logger);
    const cache = {
      get: vi.fn().mockResolvedValue({ entries: [] }),
      invalidate: vi.fn(),
    };
    const scheduler = new Scheduler(
      createTestConfig(),
      queue,
      logger,
      createMockWatcher(),
      cache as unknown as MetaCache,
    );
    const tick = () =>
      (scheduler as unknown as { tick: () => Promise<void> }).tick();
    return { queue, cache, tick };
  }

  it('enqueues the selected meta and refreshes the cache after a write', async () => {
    selectNext.mockResolvedValueOnce({
      winner: {
        node: { metaPath: 'j:/a/.meta' },
        owedPhase: 'builder',
        band: 2,
      },
      wrote: true,
      timedOut: false,
    });
    const { queue, cache, tick } = emptyCorpus();
    await tick();
    expect(selectNext).toHaveBeenCalled();
    expect(cache.invalidate).toHaveBeenCalled();
    expect(queue.items.map((e) => [e.path, e.origin])).toEqual([
      ['j:/a/.meta', 'scheduled'],
    ]);
  });

  it('leaves the cache alone when Tier 2 wrote nothing', async () => {
    const { queue, cache, tick } = emptyCorpus();
    await tick();
    expect(cache.invalidate).not.toHaveBeenCalled();
    expect(queue.getState().depth).toBe(0);
  });
});
