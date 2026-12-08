/**
 * Tests for buildContextPackage — cross-ref resolution and delta-aware
 * child meta filtering.
 *
 * @module orchestrator/contextPackage.test
 */

import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import { hashText } from '../inputs/hash.js';
import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaJson } from '../schema/index.js';
import { buildContextPackage } from './contextPackage.js';

// Forward slashes, as discovery and the watcher give paths on Windows too.
const { join } = posix;
const testRoot = normalizePath(
  join(tmpdir(), `jeeves-meta-ctx-${Date.now().toString()}`),
);

function createMockWatcher(scopeFiles: string[] = []): WatcherClient {
  return {
    walk: vi.fn().mockResolvedValue(scopeFiles),
    registerRules: vi.fn().mockResolvedValue(undefined),
  };
}

function makeNode(ownerPath: string, metaPath: string) {
  return {
    ownerPath,
    metaPath,
    treeDepth: 0,
    parent: null,
    children: [] as MetaNode[],
  };
}

function writeMetaJson(dir: string, content: Partial<MetaJson>): void {
  const metaDir = join(dir, '.meta');
  mkdirSync(metaDir, { recursive: true });
  writeFileSync(join(metaDir, 'meta.json'), JSON.stringify(content));
}

describe('buildContextPackage — crossRefMetas', () => {
  let ownerDir: string;
  let metaDir: string;
  let refDirA: string;
  let refDirB: string;

  beforeEach(() => {
    ownerDir = join(testRoot, 'owner');
    metaDir = join(ownerDir, '.meta');
    refDirA = join(testRoot, 'refA');
    refDirB = join(testRoot, 'refB');
    mkdirSync(metaDir, { recursive: true });
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  it('resolves cross-refs that exist and have _content', async () => {
    writeMetaJson(refDirA, {
      _id: '550e8400-e29b-41d4-a716-446655440000',
      _content: 'Ref A content',
    });

    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [refDirA],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(ctx.crossRefMetas).toHaveProperty(refDirA, 'Ref A content');
  });

  it('sets null for missing cross-refs', async () => {
    const missingPath = join(testRoot, 'nonexistent');
    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [missingPath],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(ctx.crossRefMetas).toHaveProperty(missingPath, null);
  });

  it('silently ignores self-references (ownerPath)', async () => {
    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [ownerDir],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(Object.keys(ctx.crossRefMetas)).toHaveLength(0);
  });

  it('silently ignores self-references (metaPath)', async () => {
    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [metaDir],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(Object.keys(ctx.crossRefMetas)).toHaveLength(0);
  });

  it('deduplicates cross-ref paths', async () => {
    writeMetaJson(refDirA, {
      _id: '550e8400-e29b-41d4-a716-446655440000',
      _content: 'Ref A content',
    });

    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [refDirA, refDirA, refDirA],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(Object.keys(ctx.crossRefMetas)).toHaveLength(1);
    expect(ctx.crossRefMetas[refDirA]).toBe('Ref A content');
  });

  it('returns empty crossRefMetas when _crossRefs is absent', async () => {
    const meta: MetaJson = { _id: '550e8400-e29b-41d4-a716-446655440001' };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(ctx.crossRefMetas).toEqual({});
  });

  it('returns empty crossRefMetas when _crossRefs is empty array', async () => {
    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(ctx.crossRefMetas).toEqual({});
  });

  it('sets null for ref that exists but has no _content', async () => {
    writeMetaJson(refDirB, { _id: '550e8400-e29b-41d4-a716-446655440000' });

    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440001',
      _crossRefs: [refDirB],
    };
    const node = makeNode(ownerDir, metaDir);
    const watcher = createMockWatcher();

    const ctx = await buildContextPackage(node, meta, watcher);

    expect(ctx.crossRefMetas[refDirB]).toBeNull();
  });
});

describe('buildContextPackage — delta-aware context (Decisions 271, 276)', () => {
  const T1 = '2026-04-01T00:00:00.000Z';
  const T2 = '2026-05-01T00:00:00.000Z';
  let ownerDir: string;
  let child: MetaNode;
  let node: MetaNode;
  let oldFile: string;
  let newFile: string;

  beforeEach(() => {
    ownerDir = join(testRoot, 'parent');
    mkdirSync(join(ownerDir, '.meta'), { recursive: true });
    const childOwner = join(ownerDir, 'child');
    child = makeNode(childOwner, join(childOwner, '.meta'));
    writeMetaJson(childOwner, { _content: 'child', _generatedAt: T2 });
    node = makeNode(ownerDir, join(ownerDir, '.meta'));
    node.children.push(child);
    oldFile = join(ownerDir, 'old.md');
    newFile = join(ownerDir, 'new.md');
    writeFileSync(oldFile, 'o');
    writeFileSync(newFile, 'n');
    utimesSync(oldFile, new Date(T1), new Date(T1));
    utimesSync(newFile, new Date(T2), new Date(T2));
  });

  afterEach(() => {
    rmSync(testRoot, { recursive: true, force: true });
  });

  const build = (meta: MetaJson, previousBuildAt?: string) =>
    buildContextPackage(
      node,
      meta,
      createMockWatcher([oldFile, newFile]),
      undefined,
      { previousBuildAt },
    );

  it('treats every child and file as new for a meta never built', async () => {
    const ctx = await build({ _builder: 'brief', _generatedAt: T2 });
    expect(ctx.childMetas[child.ownerPath]).toBe('child');
    expect(ctx.deltaFiles).toEqual([oldFile, newFile]);
  });

  it('counts delta files from the builder record and compares child hashes', async () => {
    const meta: MetaJson = {
      _content: 'parent',
      _generatedAt: T2,
      _inputs: {
        builder: {
          startedAt: '2026-04-15T00:00:00.000Z',
          childContent: { [child.ownerPath]: hashText('child') },
          crossRefContent: {},
        },
      },
    };
    const ctx = await build(meta);
    expect(ctx.deltaFiles).toEqual([newFile]);
    expect(ctx.childMetas[child.ownerPath]).toBeNull();
  });

  it('compares a pre-0.21 meta with the previous build time it is given', async () => {
    const meta: MetaJson = { _content: 'parent', _generatedAt: T2 };
    expect((await build(meta, T1)).childMetas[child.ownerPath]).toBe('child');
    expect((await build(meta, T2)).childMetas[child.ownerPath]).toBeNull();
  });

  it('names only the cross-refs new to this build and keeps all content', async () => {
    const changed = join(testRoot, 'changed');
    const same = join(testRoot, 'same');
    writeMetaJson(changed, { _content: 'ref v2' });
    writeMetaJson(same, { _content: 'same' });
    const meta: MetaJson = {
      _content: 'parent',
      _crossRefs: [changed, same],
      _inputs: {
        builder: {
          startedAt: T1,
          childContent: {},
          crossRefContent: {
            [changed]: hashText('ref v1'),
            [same]: hashText('same'),
          },
        },
      },
    };
    const ctx = await build(meta);
    expect(ctx.crossRefMetas).toEqual({ [changed]: 'ref v2', [same]: 'same' });
    expect(ctx.newCrossRefs).toEqual([changed]);
  });

  it('uses the related metas the caller already read', async () => {
    const related = {
      children: [
        { path: child.ownerPath, content: 'given', changedAt: T2 },
        { path: '/unsynthesized', content: undefined, changedAt: undefined },
      ],
      crossRefs: [],
    };
    const meta: MetaJson = {
      _content: 'p',
      _inputs: {
        builder: { startedAt: T1, childContent: {}, crossRefContent: {} },
      },
    };
    const ctx = await buildContextPackage(
      node,
      meta,
      createMockWatcher([]),
      undefined,
      { related },
    );
    expect(ctx.childMetas[child.ownerPath]).toBe('given');
    // Not yet synthesized, not "unchanged", though its empty hash matches.
    expect(ctx.childMetas).toHaveProperty(['/unsynthesized'], undefined);
  });
});
