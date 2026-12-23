/**
 * Tests for GET /metas: list with filters and projection. The default
 * fields and the rule's owed phase are in metas.rule.test.ts; detail in
 * metas.detail.test.ts.
 *
 * @module routes/metas.test
 */

import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';
import type { RouteDeps } from './index.js';

function makeDeps(overrides: Partial<RouteDeps> = {}): RouteDeps {
  const { config: configOverrides, ...rest } = overrides;
  return makeTestDeps({
    ...rest,
    config: { depthWeight: 1, ...configOverrides },
  });
}

describe('GET /metas — list with filters', () => {
  let app: FastifyInstance;
  const listRoot = join(
    tmpdir(),
    `jeeves-meta-metas-list-${Date.now().toString()}`,
  );

  afterEach(async () => {
    await app.close();
    rmSync(listRoot, { recursive: true, force: true });
  });

  it('returns summary + metas array', async () => {
    const ownerA = join(listRoot, 'projA');
    const pathA = createTestMeta(ownerA, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const watcher = makeTestWatcher([pathA]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({ method: 'GET', url: '/metas' });
    expect(res.statusCode).toBe(200);
    const body = res.json<{
      summary: Record<string, unknown>;
      metas: unknown[];
    }>();

    expect(body).toHaveProperty('summary');
    expect(body).toHaveProperty('metas');
    expect(body.summary).toHaveProperty('total');
    expect(body.metas).toHaveLength(1);
  });

  it('pathPrefix keeps only the metas in that directory', async () => {
    const ownerA = join(listRoot, 'alpha', 'projA');
    // Has the prefix as text, but is another folder.
    const ownerB = join(listRoot, 'alpha2', 'projB');
    const pathA = createTestMeta(ownerA, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const pathB = createTestMeta(ownerB, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const watcher = makeTestWatcher([pathA, pathB]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: `/metas?pathPrefix=${encodeURIComponent(join(listRoot, 'alpha'))}`,
    });
    const body = res.json<{
      summary: { total: number };
      metas: { path: string }[];
    }>();

    expect(body.summary.total).toBe(1);
    expect(body.metas.map((m) => m.path)).toEqual([
      normalizePath(join(ownerA, '.meta')),
    ]);

    // Part of a path is not a directory.
    const partial = await app.inject({
      method: 'GET',
      url: '/metas?pathPrefix=alpha',
    });
    expect(partial.json()).toMatchObject({ summary: { total: 0 }, metas: [] });
  });

  it('hasError filter works', async () => {
    const ownerOk = join(listRoot, 'ok');
    const ownerErr = join(listRoot, 'err');
    const pathOk = createTestMeta(ownerOk, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const pathErr = createTestMeta(ownerErr, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _generatedAt: '2026-03-01T00:00:00Z',
      _error: {
        step: 'builder',
        message: 'timeout',
        timestamp: '2026-03-01T00:00:00Z',
      },
    });
    const watcher = makeTestWatcher([pathOk, pathErr]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: '/metas?hasError=true',
    });
    const body = res.json<{
      summary: { total: number };
      metas: { hasError: boolean }[];
    }>();

    expect(body.metas).toHaveLength(1);
    expect(body.metas[0]?.hasError).toBe(true);
  });

  it('staleHours filter works', async () => {
    const ownerRecent = join(listRoot, 'recent');
    const ownerOld = join(listRoot, 'old');
    const pathRecent = createTestMeta(ownerRecent, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: new Date(Date.now() - 1800_000).toISOString(), // 30 min ago
    });
    const pathOld = createTestMeta(ownerOld, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _generatedAt: new Date(Date.now() - 86400_000 * 3).toISOString(), // 3 days ago
    });
    const watcher = makeTestWatcher([pathRecent, pathOld]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: '/metas?staleHours=24',
    });
    const body = res.json<{
      summary: { total: number };
      metas: { path: string }[];
    }>();

    expect(body.metas).toHaveLength(1);
    expect(body.metas[0]?.path).toContain('old');
  });

  it('neverSynthesized=true returns only never-synthesized entries', async () => {
    const ownerSynth = join(listRoot, 'synth');
    const ownerFresh = join(listRoot, 'fresh');
    const pathSynth = createTestMeta(ownerSynth, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const pathFresh = createTestMeta(ownerFresh, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
    });
    const watcher = makeTestWatcher([pathSynth, pathFresh]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    // neverSynthesized=true: only entries with lastSynthesized === null
    const resTrue = await app.inject({
      method: 'GET',
      url: '/metas?neverSynthesized=true',
    });
    const bodyTrue = resTrue.json<{
      summary: { total: number };
      metas: { lastSynthesized: string | null }[];
    }>();
    expect(bodyTrue.metas).toHaveLength(1);
    expect(bodyTrue.metas[0]?.lastSynthesized).toBeNull();

    // neverSynthesized=false: only entries with lastSynthesized !== null
    const resFalse = await app.inject({
      method: 'GET',
      url: '/metas?neverSynthesized=false',
    });
    const bodyFalse = resFalse.json<{
      summary: { total: number };
      metas: { lastSynthesized: string | null }[];
    }>();
    expect(bodyFalse.metas).toHaveLength(1);
    expect(bodyFalse.metas[0]?.lastSynthesized).not.toBeNull();
  });

  it('field projection with custom fields query param', async () => {
    const owner = join(listRoot, 'proj');
    const path = createTestMeta(owner, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
      _architectTokens: 100,
    });
    const watcher = makeTestWatcher([path]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const res = await app.inject({
      method: 'GET',
      url: '/metas?fields=path,hasError',
    });
    const body = res.json<{ metas: Record<string, unknown>[] }>();

    expect(body.metas).toHaveLength(1);
    const meta = body.metas[0];
    expect(Object.keys(meta)).toEqual(['path', 'hasError']);
  });

  it('disabled filter works (true and false)', async () => {
    const ownerActive = join(listRoot, 'active');
    const ownerDisabled = join(listRoot, 'disabled-owner');
    const pathActive = createTestMeta(ownerActive, {
      _id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      _generatedAt: '2026-03-01T00:00:00Z',
    });
    const pathDisabled = createTestMeta(ownerDisabled, {
      _id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
      _generatedAt: '2026-03-01T00:00:00Z',
      _disabled: true,
    });
    const watcher = makeTestWatcher([pathActive, pathDisabled]);
    const deps = makeDeps({
      watcher: watcher,
    });
    app = createTestApp(deps);
    await app.ready();

    const resTrue = await app.inject({
      method: 'GET',
      url: '/metas?disabled=true',
    });
    const bodyTrue = resTrue.json<{
      metas: { disabled: boolean; path: string }[];
    }>();
    expect(bodyTrue.metas).toHaveLength(1);
    expect(bodyTrue.metas[0]?.disabled).toBe(true);
    expect(bodyTrue.metas[0]?.path).toContain('disabled-owner');

    const resFalse = await app.inject({
      method: 'GET',
      url: '/metas?disabled=false',
    });
    const bodyFalse = resFalse.json<{
      metas: { disabled: boolean; path: string }[];
    }>();
    expect(bodyFalse.metas).toHaveLength(1);
    expect(bodyFalse.metas[0]?.disabled).toBe(false);
    expect(bodyFalse.metas[0]?.path).toContain('active');
  });
});
