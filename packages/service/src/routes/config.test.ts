/**
 * @module routes/config.test
 */

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, makeTestDeps } from './__testUtils.js';

describe('GET /config', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    app = createTestApp(
      makeTestDeps({
        config: { gatewayApiKey: 'secret-key', serverKey: 'server-seed' },
      }),
    );
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns full sanitized config without path param', async () => {
    const res = await app.inject({ method: 'GET', url: '/config' });
    expect(res.statusCode).toBe(200);
    const body = res.json<Record<string, unknown>>();
    expect(body).toHaveProperty('watcherUrl', 'http://localhost:3456');
    expect(body).toHaveProperty('gatewayApiKey', '[REDACTED]');
  });

  it('returns JSONPath query result with path param', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config?path=$.port',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ count: number; result: unknown[] }>();
    expect(body.count).toBe(1);
    expect(body.result).toContain(1938);
  });

  it('redacts gatewayApiKey in sanitized config', async () => {
    const res = await app.inject({ method: 'GET', url: '/config' });
    const body = res.json<Record<string, unknown>>();
    expect(body.gatewayApiKey).toBe('[REDACTED]');
  });

  it('redacts serverKey in sanitized config', async () => {
    const res = await app.inject({ method: 'GET', url: '/config' });
    expect(res.json<Record<string, unknown>>().serverKey).toBe('[REDACTED]');
    expect(res.body).not.toContain('server-seed');
  });

  it('redacts serverKey in JSONPath query results', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config?path=$.serverKey',
    });
    expect(res.body).not.toContain('server-seed');
  });

  it('matches nothing for a secret that is not set', async () => {
    const bare = createTestApp(makeTestDeps({ config: {} }));
    const res = await bare.inject({
      method: 'GET',
      url: '/config?path=$.serverKey',
    });
    expect(res.json()).toEqual({ result: [], count: 0 });
    await bare.close();
  });

  it('returns 400 for invalid JSONPath expression', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/config?path=$[?(',
    });
    expect(res.statusCode).toBe(400);
    const body = res.json<{ code: string; message: string }>();
    expect(body.code).toBe('META_INVALID_JSONPATH');
    expect(body.message).toMatch(/^Invalid JSONPath: /);
  });

  it('echoes a deprecated metaArchiveProperty only when set (282(i))', async () => {
    const res = await app.inject({ method: 'GET', url: '/config' });
    expect(res.json<Record<string, unknown>>().metaArchiveProperty).toEqual({});
    const bare = createTestApp(
      makeTestDeps({ config: { metaArchiveProperty: undefined } }),
    );
    await bare.ready();
    const without = await bare.inject({ method: 'GET', url: '/config' });
    expect(without.json()).not.toHaveProperty('metaArchiveProperty');
    await bare.close();
  });
});
