/**
 * Tests for the queue worker: each entry runs through the sequence runner
 * with its origin; `queue.current` follows the running phase; the cached
 * meta list is refreshed after every sequence (#248, Decision 237); the
 * stats and backoff follow the result.
 *
 * @module queueWorker.test
 */

import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SequenceDeps } from './orchestrator/sequenceTypes.js';
import { SynthesisQueue } from './queue/index.js';
import type { ServiceStats } from './routes/index.js';

const runSequence = vi.hoisted(() => vi.fn());
vi.mock('./orchestrator/index.js', () => ({ runSequence }));

const { createSynthesizeFn } = await import('./queueWorker.js');

let stats: ServiceStats;
let queue: SynthesisQueue;
const logger = { debug: vi.fn(), warn: vi.fn() } as unknown as Logger;
const invalidate = vi.fn();
const resetBackoff = vi.fn();
const skipNextTick = vi.fn();
const report = vi.fn(() => Promise.resolve());
const entry = {
  path: '/a/.meta',
  origin: 'manual' as const,
  enqueuedAt: '2026-01-01T00:00:00.000Z',
};

function worker() {
  return createSynthesizeFn({
    config: {} as never,
    executor: {} as never,
    watcher: {} as never,
    queue,
    stats,
    logger,
    progress: { report },
    cache: { invalidate },
    scheduler: { resetBackoff, skipNextTick },
  });
}

const ran = (...errors: Array<string | undefined>) => ({
  outcome: 'ran',
  phases: errors.map((message) => ({
    phase: 'builder',
    result: message ? { error: { step: 'builder', message } } : {},
  })),
  ...(errors.at(-1)
    ? { error: { step: 'builder', message: errors.at(-1) } }
    : {}),
});

beforeEach(() => {
  vi.clearAllMocks();
  queue = new SynthesisQueue(logger);
  stats = {
    totalSyntheses: 0,
    totalTokens: 0,
    totalErrors: 0,
    lastCycleDurationMs: null,
    lastCycleAt: null,
  };
});

describe('queue worker', () => {
  it('runs the entry with its origin, wiring queue.current and the skip', async () => {
    runSequence.mockImplementation(async (_e: unknown, deps: SequenceDeps) => {
      deps.onSequenceStart?.('architect');
      expect(queue.currentPhase?.phase).toBe('architect');
      deps.onPhaseStart?.('builder');
      deps.onNextPhase?.('critic');
      deps.skipNextTick?.('/b/.meta');
      await deps.onProgress?.({
        type: 'phase_complete',
        path: '/a',
        tokens: 7,
      });
      // A phase with no token count is counted as nothing, with a warning.
      await deps.onProgress?.({ type: 'phase_complete', path: '/a' });
      return { outcome: 'owesNothing', phases: [] };
    });
    await worker()(entry);
    expect(runSequence).toHaveBeenCalledWith(
      { ...entry },
      expect.objectContaining({ guard: queue.guard }),
    );
    expect(queue.currentPhase).toMatchObject({ path: '/a', phase: 'critic' });
    expect(skipNextTick).toHaveBeenCalledWith('/b/.meta');
    expect(stats.totalTokens).toBe(7);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledTimes(2);
  });

  it('refreshes the meta list when no phase ran (a settle or a lift)', async () => {
    runSequence.mockResolvedValue({ outcome: 'settled', phases: [] });
    await worker()(entry);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(stats.totalSyntheses).toBe(0);
    expect(resetBackoff).not.toHaveBeenCalled();
  });

  it('counts a completed cycle once, with the sequence’s duration (279(c))', async () => {
    runSequence.mockResolvedValue({
      ...ran(undefined, undefined),
      cycleComplete: true,
    });
    await worker()(entry);
    expect(stats.totalSyntheses).toBe(1);
    expect(stats.lastCycleDurationMs).toEqual(expect.any(Number));
    expect(Date.parse(stats.lastCycleAt!)).not.toBeNaN();
  });

  it('counts no cycle for phases that did not complete one', async () => {
    runSequence.mockResolvedValue(ran(undefined, undefined));
    await worker()(entry);
    expect(stats.totalSyntheses).toBe(0);
    expect(stats.lastCycleAt).toBeNull();
    expect(stats.lastCycleDurationMs).toBeNull();
  });

  it('refreshes the meta list and resets backoff after a phase succeeds', async () => {
    runSequence.mockResolvedValue(ran(undefined, 'boom'));
    await worker()(entry);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(resetBackoff).toHaveBeenCalledTimes(1);
    expect(stats.totalErrors).toBe(1);
    expect(report).toHaveBeenCalledWith({
      type: 'error',
      path: '/a',
      phase: 'builder',
      error: 'boom',
    });
  });

  it('counts a failed phase as an error, without resetting backoff', async () => {
    runSequence.mockResolvedValue(ran('boom'));
    await worker()(entry);
    expect(stats.totalErrors).toBe(1);
    expect(resetBackoff).not.toHaveBeenCalled();
  });

  it('reports and rethrows a sequence that throws', async () => {
    runSequence.mockRejectedValue(new Error('unreadable'));
    await expect(worker()(entry)).rejects.toThrow('unreadable');
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(stats.totalErrors).toBe(1);
    expect(report).toHaveBeenCalledWith({
      type: 'error',
      path: '/a',
      error: 'unreadable',
    });
  });
});
