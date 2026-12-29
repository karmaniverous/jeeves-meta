/**
 * Test for the periodic watcher check: a restarted watcher has forgotten the
 * service's rules, so they are registered again.
 *
 * @module rules/healthCheck.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { makeTestWatcher } from '../routes/__testUtils.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { makeTestConfig } from '../test/testConfig.js';
import { WatcherHealthCheck } from './healthCheck.js';
import { RuleRegistrar } from './index.js';

const mockFetch = vi.fn<typeof fetch>();

const logger = makeTestLogger();

const config = makeTestConfig();

/** A valid watcher `GET /status` reply with the given uptime. */
function watcherStatus(uptime: number): Response {
  return new Response(
    JSON.stringify({
      name: 'watcher',
      version: '0.0.0',
      uptime,
      status: 'healthy',
      health: {},
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch);
  mockFetch.mockReset();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('WatcherHealthCheck', () => {
  it(
    're-registers rules when watcher uptime decreases',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'After a restart of the watcher the metas drop out of the search, and nothing says so.',
      },
    },
    async () => {
      const registerRules = vi
        .fn<WatcherClient['registerRules']>()
        .mockResolvedValue(undefined);
      const watcher = { ...makeTestWatcher(), registerRules };
      const registrar = new RuleRegistrar(config, logger, watcher);
      await registrar.register();
      const hc = new WatcherHealthCheck({
        watcherUrl: 'http://localhost:1936',
        intervalMs: 10_000,
        registrar,
        logger,
      });
      hc.start();

      mockFetch.mockResolvedValueOnce(watcherStatus(100));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(registerRules).toHaveBeenCalledTimes(1);

      // A lower uptime: the watcher restarted.
      mockFetch.mockResolvedValueOnce(watcherStatus(5));
      await vi.advanceTimersByTimeAsync(10_000);
      expect(registerRules).toHaveBeenCalledTimes(2);

      hc.stop();
    },
  );
});
