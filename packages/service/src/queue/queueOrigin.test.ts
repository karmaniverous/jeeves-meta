/**
 * Tests for queue entries' `origin` (0.21.0 Dev Plan task 21; Decisions
 * 244, 282(g)): each entry records where it came from, and on
 * de-duplication `manual` wins over `scheduled`.
 *
 * @module queue/queueOrigin.test
 */

import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import { SynthesisQueue } from './index.js';

const logger = { warn: vi.fn() } as unknown as Logger;

const origins = (queue: SynthesisQueue) =>
  queue.items.map((e) => [e.path, e.origin]);

describe('SynthesisQueue origin', () => {
  it('records each entry’s origin, scheduled by default', () => {
    const queue = new SynthesisQueue(logger);
    queue.enqueue('/a/.meta');
    queue.enqueue('/b/.meta', 'manual');
    queue.enqueue('/c/.meta', 'scheduled');
    expect(origins(queue)).toEqual([
      ['/a/.meta', 'scheduled'],
      ['/b/.meta', 'manual'],
      ['/c/.meta', 'scheduled'],
    ]);
  });

  it('upgrades a queued scheduled entry to manual, in place', () => {
    const queue = new SynthesisQueue(logger);
    queue.enqueue('/a/.meta', 'scheduled');
    queue.enqueue('/b/.meta', 'scheduled');
    expect(queue.enqueue('/b', 'manual')).toEqual({
      position: 1,
      alreadyQueued: true,
    });
    expect(origins(queue)).toEqual([
      ['/a/.meta', 'scheduled'],
      ['/b/.meta', 'manual'],
    ]);
  });

  it('never downgrades a manual entry to scheduled', () => {
    const queue = new SynthesisQueue(logger);
    queue.enqueue('/a/.meta', 'manual');
    queue.enqueue('/a/.meta', 'scheduled');
    expect(origins(queue)).toEqual([['/a/.meta', 'manual']]);
  });

  it('hands the origin to dequeue', () => {
    const queue = new SynthesisQueue(logger);
    queue.enqueue('/a/.meta', 'manual');
    expect(queue.dequeue()?.origin).toBe('manual');
  });
});
