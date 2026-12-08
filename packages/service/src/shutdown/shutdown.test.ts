/**
 * Tests for shutdown (0.21.0 Dev Plan task 40; Decision 272): it stops the
 * scheduler, aborts the running sequence, waits a bounded time for the
 * runner to record it, closes the server and exits.
 *
 * @module shutdown/shutdown.test
 */

import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import { shutdown, type ShutdownDeps } from './index.js';

function deps(ended: Promise<void>): ShutdownDeps & {
  order: string[];
} {
  const order: string[] = [];
  return {
    order,
    server: {
      close: vi.fn(() => {
        order.push('close');
        return Promise.resolve();
      }),
    },
    scheduler: { stop: vi.fn(() => order.push('stop')) },
    queue: {
      close: vi.fn(() => {
        order.push('queue');
        return ended.then(() => {
          order.push('ended');
        });
      }),
    },
    executor: { abort: vi.fn(() => order.push('abort')) },
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never as Logger,
    routeDeps: { shuttingDown: false },
    exit: vi.fn((code: number) => order.push(`exit ${code.toString()}`)),
    abortWaitMs: 50,
  };
}

describe('shutdown', () => {
  it('stops, aborts, waits for the runner, closes and exits', async () => {
    let end = (): void => undefined;
    const d = deps(new Promise<void>((r) => (end = r)));
    const done = shutdown(d, 'SIGTERM');
    await Promise.resolve();
    expect(d.order).toEqual(['stop', 'queue', 'abort']);
    expect(d.routeDeps?.shuttingDown).toBe(true);
    end();
    await done;
    expect(d.order).toEqual([
      'stop',
      'queue',
      'abort',
      'ended',
      'close',
      'exit 0',
    ]);
    expect(d.logger.warn).not.toHaveBeenCalled();
  });

  it('exits after the wait when the runner does not end in time', async () => {
    const d = deps(new Promise<void>(() => undefined));
    await shutdown(d, 'SIGINT');
    expect(d.order).toEqual(['stop', 'queue', 'abort', 'close', 'exit 0']);
    expect(d.logger.warn).toHaveBeenCalledWith(
      { waitMs: 50 },
      'Running sequence did not end in time; exiting anyway',
    );
  });
});
