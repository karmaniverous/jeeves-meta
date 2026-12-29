/**
 * Tests for progress reports: where they are sent, and that one that fails
 * breaks nothing.
 *
 * @module progress/progress.test
 */

import { afterEach, expect, it, vi } from 'vitest';

import { makeTestLogger } from '../test/spyLogger.js';
import { ProgressReporter } from './index.js';

const config = {
  gatewayUrl: 'http://127.0.0.1:18789',
  reportChannel: 'slack',
  reportTarget: 'C456',
  serverUrl: 'http://127.0.0.1:1934',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it(
  'sends a report to the configured target on the configured channel',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'Reports of failed rebuilds are sent to the wrong place, where nobody sees them.',
    },
  },
  async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (_url: unknown, init?: RequestInit) => {
      if (typeof init?.body !== 'string')
        return Promise.resolve(new Response('not found', { status: 404 }));
      bodies.push(JSON.parse(init.body));
      return Promise.resolve(new Response(''));
    });
    const reporter = new ProgressReporter(config, makeTestLogger());
    await reporter.report({ type: 'phase_start', path: 'x', phase: 'builder' });
    expect(bodies).toEqual([
      {
        tool: 'message',
        args: expect.objectContaining({
          target: 'C456',
          channel: 'slack',
        }) as unknown,
      },
    ]);
  },
);

it(
  'warns and goes on when the gateway is down',
  {
    meta: {
      harm: 'money',
      catches:
        'A progress post that fails makes the phase fail too, so it is paid for again.',
    },
  },
  async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
    const logger = makeTestLogger();
    const reporter = new ProgressReporter(config, logger);
    await expect(
      reporter.report({ type: 'phase_start', path: 'x', phase: 'architect' }),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalled();
  },
);
