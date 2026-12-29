/**
 * Tests for POST /config/apply: it leaks and overwrites no key, and says
 * when a change needs a restart.
 *
 * @module routes/configApply.test
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestLogger } from '../test/spyLogger.js';

vi.mock('../configHotReload.js', () => ({
  applyHotReloadedConfig: vi.fn(),
  RESTART_REQUIRED_FIELDS: ['port', 'gatewayApiKey'],
}));

const { createMetaConfigApply } = await import('../descriptor.js');
const { createTestApp, makeTestDeps } = await import('./__testUtils.js');

/**
 * Base config: includes keys the schema does not know (api, configRoot,
 * defaultArchitect, defaultCritic, customKey) and omits defaulted keys.
 */
const BASE_CONFIG = {
  watcherUrl: 'http://localhost:3456',
  schedule: '*/30 * * * *',
  port: 1938,
  gatewayApiKey: 'secret-key',
  logging: { level: 'info', file: 'meta.log' },
  metaProperty: { domains: ['meta'] },
  metaArchiveProperty: { domains: ['meta-archive'] },
  api: { keep: true },
  configRoot: 'J:/config',
  defaultArchitect: 'architect prompt',
  defaultCritic: 'critic prompt',
  customKey: 'kept',
};

const BASE_TEXT = JSON.stringify(BASE_CONFIG, null, 2) + '\n';

describe('POST /config/apply', () => {
  let app: FastifyInstance;
  let testDir: string;
  let configPath: string;
  let logger: ReturnType<typeof makeTestLogger>;

  const apply = (payload: unknown) =>
    app.inject({
      method: 'POST',
      url: '/config/apply',
      payload: payload as object,
    });

  beforeEach(async () => {
    testDir = join(
      tmpdir(),
      `config-apply-test-${Date.now().toString()}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(testDir, { recursive: true });
    configPath = join(testDir, 'config.json');
    writeFileSync(configPath, BASE_TEXT);

    logger = makeTestLogger();
    app = createTestApp(
      makeTestDeps({
        logger,
        configApply: createMetaConfigApply(configPath),
        configPath,
      }),
    );
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    rmSync(testDir, { recursive: true, force: true });
  });

  it(
    'logs a file that is not valid JSON without quoting it',
    {
      meta: {
        harm: 'secrets',
        catches:
          'The log entry for a broken config file quotes the text around the fault, which can be a key.',
      },
    },
    async () => {
      writeFileSync(configPath, '{"gatewayApiKey": hunter2}');

      await apply({ patch: { schedule: '*/5 * * * *' } });

      expect(logger.error).toHaveBeenCalledWith(
        { path: configPath, err: new Error('Config file is not valid JSON') },
        expect.stringContaining('could not be read'),
      );
    },
  );

  it(
    'returns restartRequired: true when a secret changes',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A new gateway key is reported as applied, but the old one stays in use until a restart.',
      },
    },
    async () => {
      const res = await apply({ patch: { gatewayApiKey: 'new-key' } });

      expect(res.json<{ restartRequired: boolean }>().restartRequired).toBe(
        true,
      );
      expect(res.body).not.toContain('new-key');
    },
  );

  it.each(['gatewayApiKey', 'serverKey'])(
    'refuses a patch that writes the redaction marker over %s (#263)',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'Writing back what GET /config shows replaces a stored key with the text [REDACTED].',
      },
    },
    async (field) => {
      const res = await apply({ patch: { [field]: '[REDACTED]' } });

      expect(res.statusCode).toBe(400);
      expect(res.json<{ code: string }>().code).toBe(
        'JEEVES_CONFIG_REDACTED_WRITE',
      );
      expect(readFileSync(configPath, 'utf8')).toBe(BASE_TEXT);
    },
  );
});
