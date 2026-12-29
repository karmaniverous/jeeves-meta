/**
 * Test for GET /config: anyone who reaches the port can read it, so it
 * shows no key.
 *
 * @module routes/config.test
 */

import { expect, it } from 'vitest';

import { createTestApp, makeTestDeps } from './__testUtils.js';

it.each([
  '/config',
  '/config?path=$.gatewayApiKey',
  '/config?path=$.serverKey',
])(
  'GET %s shows no key',
  {
    meta: {
      harm: 'secrets',
      catches:
        'GET /config, which needs no sign-in, shows the gateway or server key.',
    },
  },
  async (url) => {
    const app = createTestApp(
      makeTestDeps({
        config: { gatewayApiKey: 'secret-key', serverKey: 'server-seed' },
      }),
    );
    const res = await app.inject({ method: 'GET', url });
    await app.close();
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('[REDACTED]');
    expect(res.body).not.toMatch(/secret-key|server-seed/);
  },
);
