/**
 * Tests for the cached meta list: a failed refresh is not kept.
 *
 * @module cache.test
 */

import { expect, it, vi } from 'vitest';

import { MetaCache } from './cache.js';
import type { WatcherClient } from './interfaces/index.js';
import { makeTestConfig } from './test/testConfig.js';

it(
  'retries after a failed refresh',
  {
    meta: {
      harm: 'outage',
      catches:
        'One failed call to the watcher leaves the meta list broken until a restart.',
    },
  },
  async () => {
    const config = makeTestConfig();
    const watcher: WatcherClient = {
      walk: vi
        .fn<WatcherClient['walk']>()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValue([]),
      registerRules: vi.fn<WatcherClient['registerRules']>(),
    };
    const cache = new MetaCache();
    await expect(cache.get(config, watcher)).rejects.toThrow('fail');
    await expect(cache.get(config, watcher)).resolves.toMatchObject({
      entries: [],
    });
  },
);
