/**
 * Tests for the synthesis queue: one entry at a time, and an error in one
 * doesn't stop the rest.
 *
 * @module queue/queue.test
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { makeTestLogger } from '../test/spyLogger.js';
import { type QueueEntry, SynthesisQueue } from './index.js';

describe('SynthesisQueue', () => {
  let queue: SynthesisQueue;
  let logger: ReturnType<typeof makeTestLogger>;

  beforeEach(() => {
    logger = makeTestLogger();
    queue = new SynthesisQueue(logger);
  });

  it(
    'processQueue continues after errors',
    {
      meta: {
        harm: 'outage',
        catches:
          'One rebuild that throws stops the queue, and nothing after it is rebuilt.',
      },
    },
    async () => {
      const processed: string[] = [];
      const synthesizeFn = ({ path }: QueueEntry) => {
        if (path === '/meta/b')
          return Promise.reject(new Error('synthesis failed'));
        processed.push(path);
        return Promise.resolve();
      };

      queue.enqueue('/meta/a');
      queue.enqueue('/meta/b');
      queue.enqueue('/meta/c');

      await queue.processQueue(synthesizeFn);

      expect(processed).toEqual(['/meta/a', '/meta/c']);
      expect(queue.depth).toBe(0);
      expect(logger.error).toHaveBeenCalled();
    },
  );

  it(
    'processQueue is single-threaded (re-entry guard)',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'Every queued meta starts at once instead of one after the other.',
      },
    },
    async () => {
      let concurrency = 0;
      let maxConcurrency = 0;

      const synthesizeFn = async () => {
        concurrency++;
        maxConcurrency = Math.max(maxConcurrency, concurrency);
        await new Promise((resolve) => setTimeout(resolve, 10));
        concurrency--;
      };

      queue.enqueue('/meta/a');
      queue.enqueue('/meta/b');

      // Start processing, then try to re-enter.
      const p1 = queue.processQueue(synthesizeFn);
      const p2 = queue.processQueue(synthesizeFn);

      await Promise.all([p1, p2]);

      expect(maxConcurrency).toBe(1);
    },
  );
});
