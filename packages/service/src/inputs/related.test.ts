import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import type { MetaJson } from '../schema/index.js';
import { crossRefOwnerPaths, readRelatedMetas } from './related.js';

let dir: string;

function node(ownerPath: string, children: MetaNode[] = []): MetaNode {
  return {
    ownerPath,
    // As discovery builds it: a forward slash, on Windows too.
    metaPath: `${ownerPath}/.meta`,
    treeDepth: 0,
    children,
    parent: null,
  };
}

function writeMeta(ownerPath: string, meta: MetaJson): void {
  mkdirSync(join(ownerPath, '.meta'), { recursive: true });
  writeFileSync(join(ownerPath, '.meta', 'meta.json'), JSON.stringify(meta));
}

function writeArchive(ownerPath: string, name: string, meta: MetaJson): void {
  const archive = join(ownerPath, '.meta', 'archive');
  mkdirSync(archive, { recursive: true });
  writeFileSync(join(archive, name), JSON.stringify(meta));
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'related-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('readRelatedMetas', () => {
  it('reads children and cross-refs, dating each by its latest archive', async () => {
    const archived = join(dir, 'archived');
    const plain = join(dir, 'plain');
    const xref = join(dir, 'xref');
    writeMeta(archived, {
      _content: 'a',
      _generatedAt: '2026-12-05T00:00:00.000Z',
    });
    writeArchive(archived, '2026-12-01.json', {
      _archivedAt: '2026-12-01T00:00:00.000Z',
    });
    writeArchive(archived, '2026-12-02.json', {
      _archivedAt: '2026-12-02T00:00:00.000Z',
    });
    writeMeta(plain, {
      _content: 'p',
      _generatedAt: '2026-12-03T00:00:00.000Z',
    });
    writeMeta(xref, { _content: 'x' });

    const parent = node(join(dir, 'parent'), [node(archived), node(plain)]);
    const result = await readRelatedMetas(
      { _crossRefs: [xref, xref, parent.ownerPath] },
      parent,
      { changedAt: true },
    );

    expect(result).toEqual({
      children: [
        {
          path: archived,
          content: 'a',
          changedAt: '2026-12-02T00:00:00.000Z',
          generatedAt: '2026-12-05T00:00:00.000Z',
        },
        {
          path: plain,
          content: 'p',
          changedAt: '2026-12-03T00:00:00.000Z',
          generatedAt: '2026-12-03T00:00:00.000Z',
        },
      ],
      crossRefs: [{ path: xref, content: 'x', changedAt: undefined }],
    });
  });

  it('falls back to _generatedAt when the latest archive is unreadable', async () => {
    const owner = join(dir, 'bad-archive');
    writeMeta(owner, {
      _content: 'c',
      _generatedAt: '2026-12-04T00:00:00.000Z',
    });
    mkdirSync(join(owner, '.meta', 'archive'), { recursive: true });
    writeFileSync(join(owner, '.meta', 'archive', 'x.json'), '{ broken');

    const result = await readRelatedMetas(
      {},
      node(join(dir, 'p'), [node(owner)]),
      {
        changedAt: true,
      },
    );

    expect(result.children[0].changedAt).toBe('2026-12-04T00:00:00.000Z');
  });

  it('reads no change time unless asked', async () => {
    const owner = join(dir, 'dated');
    writeMeta(owner, {
      _content: 'c',
      _generatedAt: '2026-12-04T00:00:00.000Z',
    });
    const result = await readRelatedMetas(
      {},
      node(join(dir, 'p'), [node(owner)]),
    );
    expect(result.children[0].changedAt).toBeUndefined();
    expect(result.children[0].generatedAt).toBe('2026-12-04T00:00:00.000Z');
  });

  it('reads a missing or unreadable meta as absent', async () => {
    const broken = join(dir, 'broken');
    mkdirSync(join(broken, '.meta'), { recursive: true });
    writeFileSync(join(broken, '.meta', 'meta.json'), '{ not json');
    const missing = join(dir, 'missing');

    const result = await readRelatedMetas(
      { _crossRefs: [missing] },
      node(join(dir, 'p'), [node(broken)]),
    );

    expect(result).toEqual({
      children: [{ path: broken, content: undefined, changedAt: undefined }],
      crossRefs: [{ path: missing, content: undefined, changedAt: undefined }],
    });
  });
});

describe('crossRefOwnerPaths', () => {
  it('drops duplicates and the meta itself', () => {
    const self = node('/own');
    expect(
      crossRefOwnerPaths(
        { _crossRefs: ['/a', '/own', '/a', '/own/.meta', '/b'] },
        self,
      ),
    ).toEqual(['/a', '/b']);
  });
});
