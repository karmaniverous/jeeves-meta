/**
 * Tests for the scheduler tick (0.21.0 Dev Plan task 41; #231; Decisions
 * 227, 240, 249, 264, 280, 283): auto-seed first on every tick, queuing
 * one seeded meta; a tick during a sequence skips without advancing the
 * backoff count and arms one catch-up, run before the next dequeue with
 * Tier 1 alone; a path skipped on the last tick is excluded once.
 *
 * @module scheduler/schedulerTick.test
 */

import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaCache } from '../cache.js';
import type { WatcherClient } from '../interfaces/index.js';
import { type QueueEntry, SynthesisQueue } from '../queue/index.js';
import { serviceConfigSchema } from '../schema/config.js';
import { Scheduler } from './index.js';

const selectNext = vi.hoisted(() => vi.fn());
vi.mock('./selectNext.js', () => ({ selectNext }));
const seedOne = vi.hoisted(() => vi.fn());
vi.mock('./seedOne.js', () => ({ seedOne }));
vi.mock('../watcher-client/index.js', () => ({
  probeWatcher: () => Promise.resolve({}),
}));

const logger = {
  info: vi.fn(),
  debug: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  trace: vi.fn(),
} as unknown as Logger;
const entry = (path: string) => ({ node: { metaPath: path } });
const winner = (path: string) => ({
  winner: { node: { metaPath: path }, owedPhase: 'builder', band: 2 },
  wrote: false,
  timedOut: false,
});
const none = { winner: null, wrote: false, timedOut: false };

let queue: SynthesisQueue;
let scheduler: Scheduler;
let tick: () => Promise<void>;
const state = () =>
  scheduler as unknown as { tickCount: number; backoffMultiplier: number };

beforeEach(() => {
  vi.clearAllMocks();
  seedOne.mockResolvedValue(null);
  selectNext.mockResolvedValue(none);
  queue = new SynthesisQueue(logger);
  const cache = {
    get: vi
      .fn()
      .mockResolvedValue({ entries: [entry('/a/.meta'), entry('/b/.meta')] }),
    invalidate: vi.fn(),
  } as unknown as MetaCache;
  scheduler = new Scheduler(
    serviceConfigSchema.parse({ watcherUrl: 'http://w', metaProperty: {} }),
    queue,
    logger,
    {} as WatcherClient,
    cache,
  );
  tick = () => (scheduler as unknown as { tick: () => Promise<void> }).tick();
});

describe('the scheduler tick', () => {
  it('auto-seeds while a sequence runs, then skips without advancing backoff, arming a catch-up', async () => {
    queue.guard.enter('/running');
    state().backoffMultiplier = 2;
    seedOne.mockResolvedValueOnce('/seeded');
    await tick();
    expect(seedOne).toHaveBeenCalledTimes(1);
    expect(queue.items.map((e) => [e.path, e.origin])).toEqual([
      ['/seeded', 'scheduled'],
    ]);
    // A seed resets backoff (240); the skipped tick is not counted (249).
    expect(state().backoffMultiplier).toBe(1);
    expect(state().tickCount).toBe(0);
    expect(selectNext).not.toHaveBeenCalled();
    expect(
      (scheduler as unknown as { catchUpArmed: boolean }).catchUpArmed,
    ).toBe(true);
  });

  it('arms nothing when it skips only for its own seed (280)', async () => {
    seedOne.mockResolvedValueOnce('/seeded');
    await tick();
    expect(selectNext).not.toHaveBeenCalled();
    expect(
      (scheduler as unknown as { catchUpArmed: boolean }).catchUpArmed,
    ).toBe(false);
  });

  it('selects with Tier 2, skipping guarded metas, and enqueues the winner', async () => {
    selectNext.mockResolvedValueOnce(winner('/a/.meta'));
    await tick();
    const [, , options] = selectNext.mock.calls[0] as [
      unknown,
      unknown,
      { skipTier2: boolean; isGuarded: (p: string) => boolean },
    ];
    expect(options.skipTier2).toBe(false);
    queue.guard.enter('/z');
    expect(options.isGuarded('/z/.meta')).toBe(true);
    expect(queue.items[0]).toMatchObject({
      path: '/a/.meta',
      origin: 'scheduled',
    });
    expect(state().tickCount).toBe(1);
  });

  it('doubles backoff when nothing is owed, up to 4x', async () => {
    for (let i = 0; i < 4; i++) await tick();
    expect(state().backoffMultiplier).toBe(4);
  });

  it('excludes a path skipped on the last tick, once (227)', async () => {
    scheduler.skipNextTick('/a/.meta');
    await tick();
    await tick();
    const paths = (call: number) =>
      (selectNext.mock.calls[call][0] as Array<ReturnType<typeof entry>>).map(
        (e) => e.node.metaPath,
      );
    expect(paths(0)).toEqual(['/b/.meta']);
    expect(paths(1)).toEqual(['/a/.meta', '/b/.meta']);
  });

  it('counts a failed selection as finding nothing, with a warning', async () => {
    selectNext.mockRejectedValueOnce(new Error('watcher down'));
    await tick();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) as Error }),
      'Failed to discover next phase candidate',
    );
    expect(state().backoffMultiplier).toBe(2);
  });

  it('never overlaps another tick', async () => {
    let finish = (): void => undefined;
    selectNext.mockReturnValueOnce(
      new Promise(
        (r) =>
          (finish = () => {
            r(none);
          }),
      ),
    );
    const first = tick();
    await tick();
    finish();
    await first;
    expect(selectNext).toHaveBeenCalledTimes(1);
  });
});

describe('the catch-up tick', () => {
  it('runs once, before the next dequeue, from Tier 1 alone', async () => {
    scheduler.start();
    const ran: string[] = [];
    const run = async ({ path }: QueueEntry) => {
      queue.guard.enter(path);
      ran.push(path);
      // A tick fires while this sequence runs: it skips and arms.
      if (path === '/first') await tick();
      queue.guard.leave(path);
    };
    selectNext.mockResolvedValueOnce(winner('/caught-up'));
    queue.enqueue('/first');
    await queue.processQueue(run);
    scheduler.stop();

    expect(ran).toEqual(['/first', '/caught-up']);
    expect(selectNext).toHaveBeenCalledTimes(1);
    expect(selectNext.mock.calls[0][2]).toMatchObject({ skipTier2: true });
  });

  it('is not run once disarmed by stop', async () => {
    scheduler.start();
    queue.guard.enter('/running');
    await tick();
    scheduler.stop();
    await scheduler.catchUp();
    expect(selectNext).not.toHaveBeenCalled();
  });
});
