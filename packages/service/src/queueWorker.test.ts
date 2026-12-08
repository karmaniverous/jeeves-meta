/**
 * Tests for the queue worker: the cached meta list is refreshed after
 * every orchestration, a phase run or not (#248, Decision 237), and the
 * stats follow the result.
 *
 * @module queueWorker.test
 */

import type { Logger } from 'pino';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SequenceGuard } from './queue/sequenceGuard.js';
import type { ServiceStats } from './routes/index.js';

const orchestratePhase = vi.hoisted(() => vi.fn());
vi.mock('./orchestrator/index.js', () => ({ orchestratePhase }));

const { createSynthesizeFn } = await import('./queueWorker.js');

let stats: ServiceStats;
let guard: SequenceGuard;
const invalidate = vi.fn();
const resetBackoff = vi.fn();
const report = vi.fn(() => Promise.resolve());

function worker() {
  return createSynthesizeFn({
    config: {} as never,
    executor: {} as never,
    watcher: {} as never,
    queue: { setCurrentPhase: vi.fn(), guard } as never,
    stats,
    logger: { debug: vi.fn(), warn: vi.fn() } as unknown as Logger,
    progress: { report },
    cache: { invalidate },
    scheduler: { resetBackoff },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  guard = new SequenceGuard();
  stats = {
    totalSyntheses: 0,
    totalTokens: 0,
    totalErrors: 0,
    lastCycleDurationMs: null,
    lastCycleAt: null,
  };
});

describe('queue worker', () => {
  it('holds the path in the sequence guard while it runs (Decision 242)', async () => {
    let held = false;
    orchestratePhase.mockImplementation(() => {
      held = guard.has('/a');
      return Promise.reject(new Error('boom'));
    });
    await expect(worker()('/a/.meta')).rejects.toThrow('boom');
    expect(held).toBe(true);
    expect(guard.size).toBe(0);
  });

  it('refreshes the meta list when no phase ran (a settle or a bump)', async () => {
    orchestratePhase.mockResolvedValue({ executed: false });
    await worker()('/a/.meta');
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(stats.totalSyntheses).toBe(0);
  });

  it('refreshes the meta list and counts a phase that ran', async () => {
    orchestratePhase.mockResolvedValue({ executed: true, phaseResult: {} });
    await worker()('/a/.meta');
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(stats.totalSyntheses).toBe(1);
    expect(resetBackoff).toHaveBeenCalledTimes(1);
  });

  it('counts a failed phase as an error, without resetting backoff', async () => {
    orchestratePhase.mockResolvedValue({
      executed: true,
      phaseResult: { error: { step: 'builder', message: 'boom' } },
    });
    await worker()('/a/.meta');
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(stats.totalErrors).toBe(1);
    expect(resetBackoff).not.toHaveBeenCalled();
  });
});
