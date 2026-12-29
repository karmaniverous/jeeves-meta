/**
 * Tests for applying a changed config to the running service: what takes
 * effect does, what needs a restart says so, and no secret is logged.
 *
 * @module configHotReload.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { MetaCache } from './cache.js';
import {
  applyHotReloadedConfig,
  clearConfigHotReloadRuntime,
  registerConfigHotReloadRuntime,
} from './configHotReload.js';
import { SynthesisQueue } from './queue/index.js';
import { makeTestWatcher } from './routes/__testUtils.js';
import { Scheduler } from './scheduler/index.js';
import { makeTestLogger } from './test/spyLogger.js';
import { makeTestConfig } from './test/testConfig.js';

describe('applyHotReloadedConfig', () => {
  afterEach(() => {
    clearConfigHotReloadRuntime();
    vi.useRealTimers();
  });

  it(
    'warns on each restart-required field that changed',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A changed setting that needs a restart is ignored, and nothing says so.',
      },
    },
    () => {
      const config = makeTestConfig({
        port: 1938,
        watcherUrl: 'http://127.0.0.1:1936',
        gatewayUrl: 'http://127.0.0.1:18789',
        gatewayApiKey: 'old',
      });
      const logger = makeTestLogger();
      registerConfigHotReloadRuntime({ config, logger, scheduler: null });

      applyHotReloadedConfig(
        makeTestConfig({
          port: 2000,
          watcherUrl: 'http://127.0.0.1:2001',
          gatewayUrl: 'http://127.0.0.1:2002',
          gatewayApiKey: 'new',
        }),
      );

      for (const field of ['port', 'watcherUrl', 'gatewayUrl', 'gatewayApiKey'])
        expect(logger.warn).toHaveBeenCalledWith(
          expect.objectContaining({ field }),
          expect.stringContaining('requires restart'),
        );
    },
  );

  it(
    'runs on the new schedule only',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A new schedule is logged as applied, but the old one keeps running.',
      },
    },
    async () => {
      vi.useFakeTimers();
      const config = makeTestConfig({ schedule: '* * * * * *' });
      const logger = makeTestLogger();
      const cache = new MetaCache();
      const look = vi.spyOn(cache, 'get');
      const scheduler = new Scheduler(
        config,
        new SynthesisQueue(logger),
        logger,
        makeTestWatcher(),
        cache,
      );
      scheduler.start();
      registerConfigHotReloadRuntime({ config, logger, scheduler });

      applyHotReloadedConfig(makeTestConfig({ schedule: '0 0 2 1 *' }));
      await vi.advanceTimersByTimeAsync(5000);

      expect(look).not.toHaveBeenCalled();
      expect(scheduler.nextRunAt?.getDate()).toBe(2);
      scheduler.stop();
    },
  );

  it(
    'never logs a secret, old or new',
    {
      meta: {
        harm: 'secrets',
        catches: 'A changed gateway or server key is written to the log.',
      },
    },
    () => {
      const logger = makeTestLogger();
      registerConfigHotReloadRuntime({
        config: makeTestConfig({
          gatewayApiKey: 'old-key',
          serverKey: 'old-seed',
        }),
        logger,
        scheduler: null,
      });

      applyHotReloadedConfig(
        makeTestConfig({ gatewayApiKey: 'new-key', serverKey: 'new-seed' }),
      );

      expect(logger.warn).toHaveBeenCalledWith(
        {
          field: 'gatewayApiKey',
          oldValue: '[REDACTED]',
          newValue: '[REDACTED]',
        },
        expect.stringContaining('requires restart'),
      );
      const logged = JSON.stringify([
        logger.warn.mock.calls,
        logger.info.mock.calls,
      ]);
      expect(logged).toContain('serverKey');
      expect(logged).not.toMatch(/(old|new)-(key|seed)/);
    },
  );

  it(
    'hot-reloads generic fields (not restart-required, schedule, or logging)',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A changed setting is logged as applied, but the old value stays in use.',
      },
    },
    () => {
      const config = makeTestConfig({
        depthWeight: 0.5,
        maxArchive: 20,
        skipUnchanged: true,
      });
      const logger = makeTestLogger();
      registerConfigHotReloadRuntime({ config, logger, scheduler: null });

      applyHotReloadedConfig(
        makeTestConfig({
          depthWeight: 1.0,
          maxArchive: 50,
          skipUnchanged: false,
        }),
      );

      expect(config.depthWeight).toBe(1.0);
      expect(config.maxArchive).toBe(50);
      expect(config.skipUnchanged).toBe(false);
    },
  );

  it(
    'hot-reloads defaultSteer when it is set, changed and removed',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A setting removed from the config stays in use until a restart.',
      },
    },
    () => {
      const config = makeTestConfig({});
      const logger = makeTestLogger();
      registerConfigHotReloadRuntime({ config, logger, scheduler: null });

      applyHotReloadedConfig(makeTestConfig({ defaultSteer: 'first' }));
      expect(config.defaultSteer).toBe('first');

      applyHotReloadedConfig(makeTestConfig({ defaultSteer: 'second' }));
      expect(config.defaultSteer).toBe('second');

      applyHotReloadedConfig(makeTestConfig({}));
      expect('defaultSteer' in config).toBe(false);
    },
  );
});
