/**
 * Test for shutdown: it stops the running rebuild, and waits until that is
 * recorded before the process ends.
 *
 * @module shutdown/shutdown.test
 */

import { expect, it, vi } from 'vitest';

import { SynthesisQueue } from '../queue/index.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { shutdown } from './index.js';

it(
  'waits for the running rebuild to end before it exits',
  {
    meta: {
      harm: 'data-loss',
      catches:
        'Stopping the service cuts off a rebuild in the middle of saving a meta.',
    },
  },
  async () => {
    const order: string[] = [];
    const logger = makeTestLogger();
    const queue = new SynthesisQueue(logger);
    let save = (): void => undefined;
    queue.enqueue('/a/.meta');
    queue.enqueue('/b/.meta');
    void queue.processQueue(async ({ path }) => {
      order.push(`started ${path}`);
      await new Promise<void>((resolve) => (save = resolve));
      order.push(`saved ${path}`);
    });

    const done = shutdown(
      {
        server: { close: () => Promise.resolve() },
        scheduler: { stop: vi.fn() },
        queue,
        executor: { abort: () => order.push('aborted') },
        logger,
        exit: () => order.push('exited'),
        abortWaitMs: 1000,
      },
      'SIGTERM',
    );
    await new Promise((r) => setTimeout(r, 20));
    save();
    await done;
    expect(order).toEqual([
      'started /a/.meta',
      'aborted',
      'saved /a/.meta',
      'exited',
    ]);
  },
);
