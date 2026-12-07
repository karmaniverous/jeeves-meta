/**
 * PATCH /metas/:path's body hides the engine's bookkeeping fields
 * (`_inputs`, `_emptyBrief`) but the write keeps them (Decisions 257,
 * 279(b)).
 *
 * @module routes/metasUpdate.bookkeeping.test
 */

import { readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const root = join(tmpdir(), `jeeves-meta-patch-bk-${Date.now().toString()}`);

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('PATCH /metas/:path bookkeeping fields', () => {
  it('leaves _inputs and _emptyBrief out of the body, not the file', async () => {
    const owner = join(root, 'owner');
    const stored = {
      _id: 'm',
      _content: 'text',
      _inputs: { builder: { startedAt: '2026-01-01T00:00:00.000Z' } },
      _emptyBrief: { attempts: 2, outputChars: 0, tokens: 9 },
    };
    const metaJsonPath = createTestMeta(owner, stored);
    const app = createTestApp(
      makeTestDeps({ watcher: makeTestWatcher([metaJsonPath]) }),
    );
    await app.ready();

    const res = await app.inject({
      method: 'PATCH',
      url: `/metas/${encodeURIComponent(normalizePath(owner))}`,
      payload: { _steer: 'focus' },
    });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(res.json<{ meta: unknown }>().meta).toEqual({
      _id: 'm',
      _steer: 'focus',
    });
    expect(JSON.parse(readFileSync(metaJsonPath, 'utf8'))).toEqual({
      ...stored,
      _steer: 'focus',
    });
  });
});
