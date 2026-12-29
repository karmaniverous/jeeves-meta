/**
 * Test for the tools that change a meta: what the agent asked for is sent.
 *
 * @module customTools.test
 */

import { afterEach, expect, it, vi } from 'vitest';

import { buildCustomTools } from './customTools.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

it(
  'meta_update sends the updates as the PATCH body',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'The tool drops the changes on the way and still reports success to the agent.',
    },
  },
  async () => {
    const fetchStub = vi.fn<typeof fetch>(() =>
      Promise.resolve(Response.json({})),
    );
    vi.stubGlobal('fetch', fetchStub);
    const tool = buildCustomTools('http://127.0.0.1:1938').find(
      (t) => t.name === 'meta_update',
    );
    await tool!.execute('id', {
      path: 'j:/a',
      updates: { _steer: null, _emphasis: 2 },
    });
    expect(fetchStub).toHaveBeenCalledWith(
      'http://127.0.0.1:1938/metas/j%3A%2Fa',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ _steer: null, _emphasis: 2 }),
      }),
    );
  },
);
