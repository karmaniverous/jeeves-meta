/**
 * Test for GET /status: a health check never waits for the files.
 *
 * @module routes/status.test
 */

import { afterEach, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { createTestApp, makeTestDeps, makeTestWatcher } from './__testUtils.js';

afterEach(() => {
  vi.useRealTimers();
});

it(
  'answers from the last list while a refresh hangs',
  {
    meta: {
      harm: 'outage',
      catches:
        'GET /status waits for a walk of all files, so the health check times out and takes the service for dead.',
    },
  },
  async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const walk = vi
      .fn<WatcherClient['walk']>()
      .mockResolvedValueOnce([])
      .mockReturnValue(new Promise(() => undefined));
    const watcher = { ...makeTestWatcher(), walk };
    const app = createTestApp(makeTestDeps({ watcher }));
    const status = () => app.inject({ method: 'GET', url: '/status' });
    await status();
    vi.advanceTimersByTime(3_600_000);
    expect((await status()).statusCode).toBe(200);
    expect(walk).toHaveBeenCalledTimes(2);
    await app.close();
  },
);
