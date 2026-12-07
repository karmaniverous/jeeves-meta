/**
 * Tests for GET /preview — dry-run synthesis preview.
 *
 * @module routes/preview.test
 */

import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeStructureHash } from '../structureHash.js';
import {
  createTestApp,
  createTestMeta,
  makeFailingTestWatcher,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const previewRoot = join(
  tmpdir(),
  `jeeves-meta-preview-${Date.now().toString()}`,
);

describe('GET /preview', () => {
  let app: FastifyInstance;

  afterEach(async () => {
    await app.close();
    rmSync(previewRoot, { recursive: true, force: true });
  });

  it('returns preview for stalest candidate when no path query', async () => {
    const ownerA = join(previewRoot, 'old');
    const ownerB = join(previewRoot, 'recent');
    const pathA = createTestMeta(ownerA, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 86400_000 * 7).toISOString(),
    });
    const pathB = createTestMeta(ownerB, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    const watcher = makeTestWatcher([pathA, pathB]);
    const deps = makeTestDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/preview' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ path: string }>();

    expect(body).toHaveProperty('path');
    // Stalest should be the old one
    expect(body.path).toContain('old');
  });

  it('returns preview for specific path when path query provided', async () => {
    const owner = join(previewRoot, 'specific');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const deps = makeTestDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const metaDir = join(owner, '.meta');
    const res = await app.inject({
      method: 'GET',
      url: `/preview?path=${encodeURIComponent(metaDir)}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{ path: string }>();

    expect(body.path).toContain('specific');
  });

  it('returns 503 when watcher is unreachable', async () => {
    const watcher = makeFailingTestWatcher();
    const deps = makeTestDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/preview' });
    expect(res.statusCode).toBe(503);
    const body = res.json<{ code: string }>();

    expect(body.code).toBe('META_WATCHER_UNAVAILABLE');
  });

  it('response includes architectWillRun, scope, staleness, estimatedTokens', async () => {
    const owner = join(previewRoot, 'full');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 86400_000).toISOString(),
      _builder: 'cached builder prompt',
      _architectTokens: 100,
      _builderTokens: 200,
      _criticTokens: 50,
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const deps = makeTestDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/preview' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      architectWillRun: boolean;
      scope: Record<string, unknown>;
      staleness: Record<string, unknown>;
      estimatedTokens: Record<string, number>;
    }>();

    expect(body).toHaveProperty('architectWillRun');
    expect(body).toHaveProperty('scope');
    expect(body).toHaveProperty('staleness');
    expect(body).toHaveProperty('estimatedTokens');
    expect(body.staleness).toHaveProperty('seconds');
    expect(body.staleness).toHaveProperty('score');
    expect(body.scope).toHaveProperty('ownedFiles');
    expect(body.scope).toHaveProperty('childMetas');
  });

  it('returns 404 when specified path does not exist', async () => {
    const owner = join(previewRoot, 'existing');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const deps = makeTestDeps({ watcher });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: `/preview?path=${encodeURIComponent('j:/does/not/exist/.meta')}`,
    });
    expect(res.statusCode).toBe(404);
    const body = res.json<{ code: string }>();
    expect(body.code).toBe('META_NOT_FOUND');
  });

  it('deltaFilesTruncated is true when delta files exceed previewDeltaFilesCap', async () => {
    const owner = join(previewRoot, 'delta-cap');
    // _generatedAt in the past so newly-created scope files count as delta files
    const generatedAt = new Date(Date.now() - 60_000).toISOString(); // 1 min ago
    const metaJsonPath = createTestMeta(owner, {
      _id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
      _generatedAt: generatedAt,
    });

    // Create 3 scope files in the owner directory (not under .meta/).
    // Their on-disk mtimes are current, which is newer than generatedAt.
    const scopeFiles = ['scope-a.ts', 'scope-b.ts', 'scope-c.ts'].map(
      (name) => {
        const fp = join(owner, name);
        writeFileSync(fp, 'content');
        return fp;
      },
    );

    // Use a mock that routes the two walk() calls separately:
    //   1st call (discoverMetas): '**/.meta/meta.json'  → return only the meta
    //   2nd call (getScopeFiles): '<ownerPath>/**'       → return meta + scope files
    const customWatcher = {
      walk: vi
        .fn()
        .mockResolvedValueOnce([metaJsonPath]) // discoverMetas
        .mockResolvedValue([metaJsonPath, ...scopeFiles]), // getScopeFiles
      registerRules: vi.fn().mockResolvedValue(undefined),
      scan: vi.fn().mockResolvedValue({ points: [], cursor: null }),
    };

    // Cap at 2, but we have 3 delta scope files — so deltaFilesTruncated must be true
    const deps = makeTestDeps({
      watcher: customWatcher,
      config: { previewDeltaFilesCap: 2 },
    });
    app = createTestApp(deps);
    await app.ready();

    const metaDir = join(owner, '.meta');
    const res = await app.inject({
      method: 'GET',
      url: `/preview?path=${encodeURIComponent(metaDir)}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      scope: { deltaFilesTruncated: boolean; deltaCount: number };
    }>();
    expect(body.scope.deltaFilesTruncated).toBe(true);
    // deltaCount is the total before truncation
    expect(body.scope.deltaCount).toBe(3);
  });

  it('deltaFilesTruncated is false when delta files are within cap', async () => {
    const owner = join(previewRoot, 'delta-within-cap');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'dddddddd-dddd-dddd-dddd-dddddddddddd',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const deps = makeTestDeps({
      watcher,
      config: { previewDeltaFilesCap: 100 },
    });
    app = createTestApp(deps);
    await app.ready();

    const metaDir = join(owner, '.meta');
    const res = await app.inject({
      method: 'GET',
      url: `/preview?path=${encodeURIComponent(metaDir)}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      scope: { deltaFilesTruncated: boolean };
    }>();
    expect(body.scope.deltaFilesTruncated).toBe(false);
  });

  it('architect is triggered for fresh meta (no _builder)', async () => {
    const owner = join(previewRoot, 'fresh');
    const metaJsonPath = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
      // No _builder field — first run
    });
    const watcher = makeTestWatcher([metaJsonPath]);
    const deps = makeTestDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/preview' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      architectWillRun: boolean;
      architectReason: string;
    }>();

    expect(body.architectWillRun).toBe(true);
    expect(body.architectReason).toContain('no cached builder');
  });

  it('shows a failed builder as failed and owing the builder (0.20 behaviour, until task 20)', async () => {
    const owner = join(previewRoot, 'failed-builder');
    const metaJsonPath = createTestMeta(owner, {
      _content: '# Synthesis',
      _builder: 'Brief',
      _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
      _structureHash: computeStructureHash([]),
      _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
    });
    app = createTestApp(
      makeTestDeps({ watcher: makeTestWatcher([metaJsonPath]) }),
    );
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: `/preview?path=${encodeURIComponent(join(owner, '.meta'))}`,
    });

    const body = res.json<{
      owedPhase: string;
      phaseState: { builder: string };
    }>();
    expect(body.owedPhase).toBe('builder');
    expect(body.phaseState.builder).toBe('failed');
  });
});
