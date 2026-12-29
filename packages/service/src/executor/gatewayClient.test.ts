/**
 * The gateway client's look at a session, when the gateway doesn't answer it.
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

describe('GatewayClient.sessionInfo', () => {
  it.each<[string, number, object]>([
    ['fails', 500, {}],
    ['is refused with ok: false', 200, { ok: false, result: {} }],
  ])(
    'counts a lookup that %s as not complete',
    {
      meta: {
        harm: 'money',
        catches:
          'A failed look at the session list counts as the session having ended, so its work is thrown away and paid for again.',
      },
    },
    async (_name, status, body) => {
      answer(status, body);
      await expect(client.sessionInfo('k')).resolves.toEqual({
        completed: false,
        timedOut: false,
      });
    },
  );
});
