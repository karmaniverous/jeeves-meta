/**
 * GET /metas/:path archive reads and bookkeeping fields: archives come from
 * disk whatever the watcher holds, projected like the meta; `_inputs` is
 * never shown; `_emptyBrief` is (#233; Decisions 257, 267, 273(f)).
 *
 * @module routes/metas.archive.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import { createTestApp, makeTestDeps, makeTestWatcher } from './__testUtils.js';

const root = join(tmpdir(), `jeeves-meta-archive-${Date.now().toString()}`);
const ownerDir = join(root, 'owner');
const metaDir = join(ownerDir, '.meta');

const INPUTS = { architect: { steer: 'h1' } };
const EMPTY_BRIEF = { attempts: 1, outputChars: 0, tokens: 7 };

/** A snapshot as the archive writer stores it. */
function snapshot(id: string, at: string): Record<string, unknown> {
  return {
    _id: id,
    _content: `content ${id}`,
    _inputs: INPUTS,
    _archived: true,
    _archivedAt: at,
  };
}

/** A watcher point the 0.19.0 `meta-archive` rule would have tagged. */
const watcherPoint = {
  payload: {
    file_path: `${normalizePath(metaDir)}/archive/x.json`,
    meta_id: 'from-watcher',
    archived: true,
  },
};

let app: FastifyInstance;
let scan: Mock<NonNullable<WatcherClient['scan']>>;

/** GET the meta with a query string. */
async function detail(query: string): Promise<Record<string, unknown>> {
  const encoded = encodeURIComponent(normalizePath(ownerDir));
  const res = await app.inject({
    method: 'GET',
    url: `/metas/${encoded}?${query}`,
  });
  expect(res.statusCode).toBe(200);
  return res.json<Record<string, unknown>>();
}

beforeEach(async () => {
  mkdirSync(join(metaDir, 'archive'), { recursive: true });
  writeFileSync(
    join(metaDir, 'meta.json'),
    JSON.stringify({
      _id: 'live',
      _generatedAt: '2026-03-10T07:00:00Z',
      _content: 'live content',
      _inputs: INPUTS,
      _emptyBrief: EMPTY_BRIEF,
    }),
  );
  writeFileSync(
    join(metaDir, 'archive', '2026-03-08T07-00-00.000Z.json'),
    JSON.stringify(snapshot('a', '2026-03-08T07:00:00.000Z')),
  );
  writeFileSync(
    join(metaDir, 'archive', '2026-03-09T07-00-00.000Z.json'),
    JSON.stringify(snapshot('b', '2026-03-09T07:00:00.000Z')),
  );
  scan = vi
    .fn<NonNullable<WatcherClient['scan']>>()
    .mockResolvedValue({ points: [watcherPoint], cursor: null });
  app = createTestApp(
    makeTestDeps({
      watcher: makeTestWatcher([join(metaDir, 'meta.json')], scan),
    }),
  );
  await app.ready();
});

afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

describe('GET /metas/:path archive (#233)', () => {
  it('reads every snapshot from disk, newest first, never the watcher', async () => {
    const body = await detail('includeArchive=true');
    expect(scan).not.toHaveBeenCalled();
    expect(body.archive).toEqual([
      { _id: 'b', _archived: true, _archivedAt: '2026-03-09T07:00:00.000Z' },
      { _id: 'a', _archived: true, _archivedAt: '2026-03-08T07:00:00.000Z' },
    ]);
  });

  it('returns the N most recent snapshots', async () => {
    const body = await detail('includeArchive=1');
    expect(body.archive).toEqual([
      { _id: 'b', _archived: true, _archivedAt: '2026-03-09T07:00:00.000Z' },
    ]);
  });

  it('answers an empty archive when the meta has no snapshots', async () => {
    rmSync(join(metaDir, 'archive'), { recursive: true });
    expect((await detail('includeArchive=true')).archive).toEqual([]);
  });

  it('projects snapshots with the fields= list, _inputs never', async () => {
    const body = await detail(
      'includeArchive=true&fields=_id,_content,_inputs,_archivedAt',
    );
    expect(body.meta).toEqual({ _id: 'live', _content: 'live content' });
    expect(body.archive).toEqual([
      {
        _id: 'b',
        _content: 'content b',
        _archivedAt: '2026-03-09T07:00:00.000Z',
      },
      {
        _id: 'a',
        _content: 'content a',
        _archivedAt: '2026-03-08T07:00:00.000Z',
      },
    ]);
  });
});

describe('GET /metas/:path bookkeeping fields', () => {
  it('shows _emptyBrief and hides _inputs and the large fields', async () => {
    const body = await detail('');
    expect(body.meta).toEqual({
      _id: 'live',
      _generatedAt: '2026-03-10T07:00:00Z',
      _emptyBrief: EMPTY_BRIEF,
    });
  });

  it('shows _emptyBrief when fields= names it', async () => {
    const body = await detail('fields=_emptyBrief,_inputs');
    expect(body.meta).toEqual({ _emptyBrief: EMPTY_BRIEF });
  });
});
