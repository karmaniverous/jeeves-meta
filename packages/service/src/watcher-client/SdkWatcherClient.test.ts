/**
 * Test for the watcher client's retries: they end.
 *
 * @module watcher-client/SdkWatcherClient.test
 */

import { describe, expect, it, vi } from 'vitest';

import { SdkWatcherClient } from './SdkWatcherClient.js';

const BASE = 'http://localhost:1936';

/** A JSON response with the given status. */
function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** A standard error body for a non-2xx status. */
function errorBody(status: number): Response {
  return json({ statusCode: status, error: 'Error', message: 'boom' }, status);
}

/** A client with instant backoff over the given fetch mock. */
function client(fetchImpl: typeof fetch, maxRetries: number) {
  return new SdkWatcherClient({
    baseUrl: BASE,
    maxRetries,
    backoffBaseMs: 1,
    backoffFactor: 1,
    fetch: fetchImpl,
  });
}

describe('SdkWatcherClient retry policy', () => {
  it(
    'gives up after maxRetries retries',
    {
      meta: {
        harm: 'outage',
        catches:
          'A watcher that keeps failing is asked without end, so the scheduler never gets to its next tick.',
      },
    },
    async () => {
      const fetchImpl = vi.fn<typeof fetch>(() =>
        Promise.resolve(errorBody(500)),
      );
      await expect(client(fetchImpl, 2).walk(['*'])).rejects.toThrow(
        'HTTP 500',
      );
      expect(fetchImpl).toHaveBeenCalledTimes(3);
    },
  );
});
