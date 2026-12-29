/**
 * @module createMetaClient.test
 * Test for the client's timeout: a service that hangs doesn't hang its caller.
 */

import { expect, it } from 'vitest';

import { createMetaClient } from './createMetaClient.js';

it(
  'ends a call that outlives its timeout',
  {
    meta: {
      harm: 'outage',
      catches:
        'The timeout never reaches the request, so a service that hangs blocks whoever called it for good.',
    },
  },
  async () => {
    const client = createMetaClient({
      baseUrl: 'http://x',
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'TimeoutError'));
          });
        }),
    });
    await expect(
      client.queue(undefined, { timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: 'timeout' });
  },
);
