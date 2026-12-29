/**
 * Test that a score too large for JSON doesn't break the reply that lists
 * it.
 *
 * @module api/errorContract.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from '../routes/__testUtils.js';

it.each(['/queue', '/status'])(
  'GET %s answers with a meta whose weighted staleness is too large for a number',
  {
    meta: {
      harm: 'outage',
      catches:
        'One deep meta with a large _emphasis scores Infinity, which JSON cannot hold, and the whole reply becomes a 500.',
    },
  },
  async (url) => {
    const root = mkdtempSync(join(tmpdir(), 'infinite-'));
    const watcher = makeTestWatcher([
      createTestMeta(root),
      createTestMeta(join(root, 'child'), { _emphasis: 1e6 }),
    ]);
    const app = createTestApp(makeTestDeps({ watcher }));
    const res = await app.inject({ method: 'GET', url });
    await app.close();
    rmSync(root, { recursive: true, force: true });
    expect(res.statusCode).toBe(200);
    // The child is in the reply, as the first to build.
    expect(res.body).toContain('child/.meta');
  },
);
