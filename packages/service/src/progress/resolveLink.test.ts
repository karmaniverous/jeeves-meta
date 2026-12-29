/**
 * Test for asking jeeves-server for a link: the server key stays here.
 *
 * @module progress/resolveLink.test
 */

import { afterEach, expect, it, vi } from 'vitest';

import { resolveLink } from './resolveLink.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

it(
  'never puts the server key in the URL',
  {
    meta: {
      harm: 'secrets',
      catches:
        'The server key itself goes into a URL instead of the key derived from it, so it ends up in request logs.',
    },
  },
  async () => {
    const fetch = vi.fn((_url: string) => Promise.resolve(Response.json({})));
    vi.stubGlobal('fetch', fetch);
    await resolveLink('/a', 'http://server', 'top-secret');
    const [url] = fetch.mock.calls[0];
    expect(new URL(url).searchParams.get('k')).toBeTruthy();
    expect(url).not.toContain('top-secret');
  },
);
