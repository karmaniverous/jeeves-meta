/**
 * What every caller relies on when something goes wrong: an unexpected
 * error is masked in the reply and logged in full, and a score too large for
 * JSON doesn't break the reply that lists it.
 *
 * @module api/errorContract.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import { pino } from 'pino';
import { expect, it } from 'vitest';

import {
  createTestApp,
  createTestMeta,
  makeFailingTestWatcher,
  makeTestDeps,
  makeTestWatcher,
} from '../routes/__testUtils.js';
import { createServer } from '../server.js';

it(
  'masks an unexpected error as a codeless 500 and logs it',
  {
    meta: {
      harm: 'secrets',
      catches:
        'The reply to an unexpected error carries its cause, which can hold a token.',
    },
  },
  async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const watcher = makeFailingTestWatcher();
    const app = createServer({
      logger: pino({ level: 'error' }, stream),
      deps: makeTestDeps({ watcher }),
    });
    const res = await app.inject({ method: 'GET', url: '/metas/j%3A%2Fx' });
    await app.close();
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('connection refused');
    expect(lines.join('')).toContain('connection refused');
  },
);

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
