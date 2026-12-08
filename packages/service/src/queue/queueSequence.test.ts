/**
 * Tests for the queue's sequence state (0.21.0 Dev Plan task 40;
 * Decisions 243, 256, 272): `queue.current` for the whole sequence, the
 * sequence abort flag, and closing the queue at shutdown.
 *
 * @module queue/queueSequence.test
 */

import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import { type QueueEntry, SynthesisQueue } from './index.js';

const logger = { warn: vi.fn(), error: vi.fn() } as unknown as Logger;

describe('queue.current across a sequence', () => {
  it('moves to the next owed phase, keeping the running phase’s start', () => {
    const queue = new SynthesisQueue(logger);
    queue.setNextPhase('critic');
    expect(queue.currentPhase).toBeNull();
    queue.setCurrentPhase('/a', 'builder');
    const { startedAt } = queue.currentPhase!;
    queue.setNextPhase('critic');
    expect(queue.currentPhase).toEqual({
      path: '/a',
      phase: 'critic',
      startedAt,
    });
  });
});

describe('the sequence abort flag', () => {
  it('aborts the running sequence and resets at the next', () => {
    const queue = new SynthesisQueue(logger);
    const first = queue.beginSequence();
    queue.requestAbort();
    expect(first.aborted).toBe(true);
    const second = queue.beginSequence();
    expect(second.aborted).toBe(false);
  });
});

describe('closing the queue', () => {
  it('drops pending entries, aborts the running sequence and settles when it ends', async () => {
    const queue = new SynthesisQueue(logger);
    let release = (): void => undefined;
    const ran: string[] = [];
    let signal: AbortSignal | undefined;
    const fn = (entry: QueueEntry) => {
      ran.push(entry.path);
      signal = queue.beginSequence();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    };
    queue.enqueue('/a');
    queue.enqueue('/b');
    const processing = queue.processQueue(fn);

    let closed = false;
    const done = queue.close().then(() => {
      closed = true;
    });
    expect(signal?.aborted).toBe(true);
    expect(queue.depth).toBe(0);
    await Promise.resolve();
    expect(closed).toBe(false);
    // A trigger during shutdown is not run either.
    queue.enqueue('/late');

    release();
    await Promise.all([processing, done]);
    expect(ran).toEqual(['/a']);
    // Closed: nothing more runs.
    queue.enqueue('/c');
    await queue.processQueue(fn);
    expect(ran).toEqual(['/a']);
  });

  it('settles at once when nothing runs', async () => {
    await expect(new SynthesisQueue(logger).close()).resolves.toBeUndefined();
  });
});

describe('the before-dequeue callback', () => {
  it('runs after each sequence, before the next dequeue; a failure is logged', async () => {
    const queue = new SynthesisQueue(logger);
    const order: string[] = [];
    queue.beforeDequeue(() => {
      order.push('before');
      return Promise.reject(new Error('tick failed'));
    });
    queue.enqueue('/a');
    queue.enqueue('/b');
    await queue.processQueue(({ path }) => {
      order.push(path);
      return Promise.resolve();
    });
    expect(order).toEqual(['/a', 'before', '/b', 'before']);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) as Error }),
      'Before-dequeue callback failed',
    );
  });
});
