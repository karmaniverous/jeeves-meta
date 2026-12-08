/**
 * The gateway client's error and status paths (0.21.0 Dev Plan task 34).
 *
 * @module executor/gatewayClient.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GatewayClient } from './gatewayClient.js';

const client = new GatewayClient('http://gw', 'key');

/** Stub fetch with one response for every call. */
function answer(status: number, body: unknown): ReturnType<typeof vi.fn> {
  const fetch = vi.fn(() =>
    Promise.resolve({
      ok: status < 300,
      status,
      json: () => Promise.resolve(body),
      text: () => Promise.resolve(JSON.stringify(body)),
    }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GatewayClient.invoke', () => {
  it('sends the tool and args with the bearer key', async () => {
    const fetch = answer(200, { ok: true, result: {} });
    await client.invoke('sessions_list', { limit: 1 });
    expect(fetch).toHaveBeenCalledWith('http://gw/tools/invoke', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer key',
      },
      body: JSON.stringify({ tool: 'sessions_list', args: { limit: 1 } }),
    });
  });

  it.each([
    ['an HTTP error', 500, { x: 1 }, 'Gateway t failed: HTTP 500 - {"x":1}'],
    ['ok: false', 200, { ok: false }, 'Gateway t error: {"ok":false}'],
    ['an error body', 200, { error: { message: 'no' } }, 'Gateway t error: no'],
  ])('throws on %s', async (_name, status, body, message) => {
    answer(status, body);
    await expect(client.invoke('t', {})).rejects.toThrow(message);
  });
});

describe('GatewayClient.sessionInfo', () => {
  it.each<[string, unknown, object]>([
    ['missing from the list', [], { completed: true, timedOut: false }],
    ['listed with no status', [{ key: 'k' }], { completed: false }],
    ['running', [{ key: 'k', status: 'running' }], { completed: false }],
    [
      'killed',
      [{ key: 'k', status: 'killed' }],
      { completed: true, timedOut: false, killed: true },
    ],
    [
      'timed out',
      [{ key: 'k', status: 'timeout', totalTokens: 4 }],
      { completed: true, timedOut: true, tokens: 4 },
    ],
  ])('reads a session %s', async (_name, sessions, expected) => {
    answer(200, { ok: true, result: { sessions } });
    await expect(client.sessionInfo('k')).resolves.toMatchObject(expected);
  });

  it('counts a failed lookup as not complete', async () => {
    answer(500, {});
    await expect(client.sessionInfo('k')).resolves.toEqual({
      completed: false,
      timedOut: false,
    });
  });
});

describe('GatewayClient.runTimeoutMs', () => {
  it.each<[unknown, number | undefined]>([
    [{ details: { runTimeoutSeconds: 30 } }, 30_000],
    [{ timeout: 5 }, 5000],
    [{ details: { runTimeoutSeconds: 0 } }, undefined],
    [{}, undefined],
  ])('%j → %s', async (result, expected) => {
    answer(200, { ok: true, result });
    await expect(client.runTimeoutMs()).resolves.toBe(expected);
  });

  it('is undefined when the query fails', async () => {
    answer(500, {});
    await expect(client.runTimeoutMs()).resolves.toBeUndefined();
  });
});
