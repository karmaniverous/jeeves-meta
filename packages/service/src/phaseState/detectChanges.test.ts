/**
 * Test for change detection on a meta last built before 0.21.
 *
 * @module phaseState/detectChanges.test
 */

import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import { EMPTY_HASH, hashText } from '../inputs/hash.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { detectChanges } from './detectChanges.js';

const BUILT = '2026-12-01T00:00:00.000Z';
const config = { skipUnchanged: true };

let dir: string;
let owner: string;
let child: MetaNode;
let node: MetaNode;
let file: string;
let childMetaJson: string;

const at = (iso: string) => new Date(iso);

function writeMeta(ownerPath: string, meta: MetaJson): string {
  mkdirSync(join(ownerPath, '.meta'), { recursive: true });
  const path = join(ownerPath, '.meta', 'meta.json');
  writeFileSync(path, JSON.stringify(meta));
  return path;
}

function touch(path: string, iso: string): void {
  utimesSync(path, at(iso), at(iso));
}

const scope = () => [file, childMetaJson];

/** A pre-0.21 built meta, consistent with its scope. */
const preBuilt = (overrides: MetaJson = {}): MetaJson => ({
  _content: 'content',
  _builder: 'brief',
  _generatedAt: BUILT,
  _structureHash: computeStructureHash(scope()),
  _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'fresh' },
  ...overrides,
});

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'detect-')));
  owner = `${dir}/owner`;
  const childOwner = `${owner}/child`;
  child = {
    ownerPath: childOwner,
    metaPath: `${childOwner}/.meta`,
    treeDepth: 1,
    children: [],
    parent: null,
  };
  node = {
    ownerPath: owner,
    metaPath: `${owner}/.meta`,
    treeDepth: 0,
    children: [child],
    parent: null,
  };
  childMetaJson = normalizePath(
    writeMeta(childOwner, { _content: 'child', _generatedAt: BUILT }),
  );
  touch(childMetaJson, BUILT);
  file = `${owner}/notes.md`;
  writeFileSync(file, 'notes');
  touch(file, BUILT);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('detectChanges', () => {
  it(
    'baselines a pre-0.21 meta without invalidating it',
    {
      meta: {
        harm: 'money',
        catches:
          'After an upgrade from before 0.21 every meta is rebuilt, although nothing changed.',
      },
    },
    async () => {
      const result = await detectChanges(preBuilt(), node, config, scope());
      expect(result.baselines).toEqual({
        architect: {
          steer: EMPTY_HASH,
          crossRefs: EMPTY_HASH,
          attemptedAt: BUILT,
          childContent: { [child.ownerPath]: hashText('child') },
          crossRefContent: {},
        },
        builder: {
          startedAt: BUILT,
          childContent: { [child.ownerPath]: hashText('child') },
          crossRefContent: {},
        },
      });
      expect(result.architectChanges).toEqual([]);
      expect(result.builderChanges).toEqual([]);
    },
  );
});
