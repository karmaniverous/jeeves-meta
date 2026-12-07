/**
 * Tests for GET /metas/:path: crossRefs status and archive reads.
 *
 * @module routes/metas.detail.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import { createTestApp, makeTestDeps, makeTestWatcher } from './__testUtils.js';
import type { RouteDeps } from './index.js';

const testRoot = join(tmpdir(), `jeeves-meta-metas-${Date.now().toString()}`);

function makeDeps(overrides: Partial<RouteDeps> = {}): RouteDeps {
  const { config: configOverrides, ...rest } = overrides;
  return makeTestDeps({
    ...rest,
    config: { depthWeight: 1, ...configOverrides },
  });
}

describe('GET /metas/:path — crossRefs status', () => {
  let app: FastifyInstance;
  let ownerDir: string;
  let metaDir: string;
  let refDirA: string;
  let refDirB: string;

  beforeEach(async () => {
    ownerDir = join(testRoot, `owner-${Date.now().toString()}`);
    metaDir = join(ownerDir, '.meta');
    refDirA = join(testRoot, 'refA');
    refDirB = join(testRoot, 'refB');

    // Create owner meta
    mkdirSync(metaDir, { recursive: true });
    writeFileSync(
      join(metaDir, 'meta.json'),
      JSON.stringify({
        _id: '550e8400-e29b-41d4-a716-446655440001',
        _generatedAt: '2026-03-08T07:00:00Z',
        _crossRefs: [refDirA, refDirB],
      }),
    );

    // Create refA meta with _content
    mkdirSync(join(refDirA, '.meta'), { recursive: true });
    writeFileSync(
      join(refDirA, '.meta', 'meta.json'),
      JSON.stringify({
        _id: '550e8400-e29b-41d4-a716-446655440002',
        _content: 'Ref A synthesis',
      }),
    );

    // refDirB has no .meta directory (missing)
    const watcher = makeTestWatcher([join(metaDir, 'meta.json')]);
    const deps = makeDeps({
      watcher: watcher,
    });

    app = createTestApp(deps);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    rmSync(testRoot, { recursive: true, force: true });
  });

  it('includes crossRefs status array in detail response', async () => {
    const encoded = encodeURIComponent(normalizePath(ownerDir));
    const res = await app.inject({
      method: 'GET',
      url: `/metas/${encoded}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{
      crossRefs: Array<{
        path: string;
        status: string;
        hasContent?: boolean;
      }>;
    }>();

    expect(Array.isArray(body.crossRefs)).toBe(true);
    expect(body.crossRefs).toHaveLength(2);

    const refA = body.crossRefs.find((r) => r.path === refDirA);
    expect(refA).toBeDefined();
    expect(refA?.status).toBe('resolved');
    expect(refA?.hasContent).toBe(true);

    const refB = body.crossRefs.find((r) => r.path === refDirB);
    expect(refB).toBeDefined();
    expect(refB?.status).toBe('missing');
  });

  it('does not include crossRefs key when _crossRefs is absent', async () => {
    // Overwrite meta.json without _crossRefs
    writeFileSync(
      join(metaDir, 'meta.json'),
      JSON.stringify({
        _id: '550e8400-e29b-41d4-a716-446655440001',
        _generatedAt: '2026-03-08T07:00:00Z',
      }),
    );

    const encoded = encodeURIComponent(normalizePath(ownerDir));
    const res = await app.inject({
      method: 'GET',
      url: `/metas/${encoded}`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<Record<string, unknown>>();
    expect(body).not.toHaveProperty('crossRefs');
  });
});

describe('GET /metas/:path — archive reads', () => {
  let app: FastifyInstance;
  let ownerDir: string;
  let metaDir: string;
  const root = join(
    tmpdir(),
    `jeeves-meta-metas-archive-${Date.now().toString()}`,
  );

  beforeEach(() => {
    ownerDir = join(root, `owner-${Date.now().toString()}`);
    metaDir = join(ownerDir, '.meta');
    mkdirSync(join(metaDir, 'archive'), { recursive: true });
    writeFileSync(
      join(metaDir, 'meta.json'),
      JSON.stringify({
        _id: '550e8400-e29b-41d4-a716-446655440010',
        _generatedAt: '2026-03-08T07:00:00Z',
      }),
    );
    writeFileSync(
      join(metaDir, 'archive', '2026-03-08T07-00-00.000Z.json'),
      JSON.stringify({ _id: 'a', archived: 'disk-a' }),
    );
    writeFileSync(
      join(metaDir, 'archive', '2026-03-09T07-00-00.000Z.json'),
      JSON.stringify({ _id: 'b', archived: 'disk-b' }),
    );
  });

  afterEach(async () => {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  });

  it('prefers watcher scan for archive history', async () => {
    const scan = vi.fn().mockResolvedValue({
      points: [
        {
          payload: {
            file_path: `${normalizePath(metaDir)}/archive/2026-03-08T07-00-00.000Z.json`,
            _id: 'a',
            archived: 'watcher-a',
          },
        },
        {
          payload: {
            file_path: `${normalizePath(metaDir)}/archive/2026-03-09T07-00-00.000Z.json`,
            _id: 'b',
            archived: 'watcher-b',
          },
        },
      ],
      cursor: null,
    });

    const watcher = makeTestWatcher([join(metaDir, 'meta.json')], scan);
    app = createTestApp(makeDeps({ watcher: watcher }));
    await app.ready();

    const encoded = encodeURIComponent(normalizePath(ownerDir));
    const res = await app.inject({
      method: 'GET',
      url: `/metas/${encoded}?includeArchive=true`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ archive: Array<{ archived: string }> }>();
    expect(scan).toHaveBeenCalledTimes(1);
    expect(body.archive.map((entry) => entry.archived)).toEqual([
      'watcher-b',
      'watcher-a',
    ]);
  });

  it('falls back to disk reads when watcher scan fails', async () => {
    const watcher = makeTestWatcher(
      [join(metaDir, 'meta.json')],
      vi.fn().mockRejectedValue(new Error('watcher down')),
    );
    app = createTestApp(makeDeps({ watcher: watcher }));
    await app.ready();

    const encoded = encodeURIComponent(normalizePath(ownerDir));
    const res = await app.inject({
      method: 'GET',
      url: `/metas/${encoded}?includeArchive=1`,
    });

    expect(res.statusCode).toBe(200);
    const body = res.json<{ archive: Array<{ archived: string }> }>();
    expect(body.archive.map((entry) => entry.archived)).toEqual(['disk-b']);
  });
});
