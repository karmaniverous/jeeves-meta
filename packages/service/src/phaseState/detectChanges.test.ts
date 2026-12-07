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
import { applyDetection, detectChanges } from './detectChanges.js';

const BUILT = '2026-12-01T00:00:00.000Z';
const LATER = '2026-12-03T00:00:00.000Z';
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
  it('baselines a pre-0.21 meta without invalidating it', async () => {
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
  });

  it('finds an own-file edit after the meta was built (#259)', async () => {
    touch(file, LATER);
    const result = await detectChanges(preBuilt(), node, config, scope());
    expect(result.builderChanges).toEqual(['scopeEdited']);
    expect(result.phaseState.builder).toBe('pending');
  });

  it("does not count a write to a child's meta.json as an edit (Decision 245)", async () => {
    touch(childMetaJson, LATER);
    const result = await detectChanges(preBuilt(), node, config, scope());
    expect(result.builderChanges).toEqual([]);
  });

  it('compares edits with the later of builder.startedAt and architect.attemptedAt', async () => {
    touch(file, '2026-12-02T00:00:00.000Z');
    const base = await detectChanges(preBuilt(), node, config, scope());
    const inputs = {
      ...base.baselines,
      architect: { ...base.baselines!.architect!, attemptedAt: LATER },
    };
    const result = await detectChanges(
      preBuilt({ _inputs: inputs }),
      node,
      config,
      scope(),
    );
    expect(result.baselines).toBeUndefined();
    expect(result.builderChanges).toEqual([]);
  });

  it('does not check edits on a meta never built or attempted', async () => {
    touch(file, LATER);
    const result = await detectChanges({}, node, config, scope());
    expect(result.baselines).toBeUndefined();
    expect(result.observed.scopeEdited).toBe(false);
  });

  it('re-runs the architect of a pre-0.21 meta when defaultSteer is set (Decision 246)', async () => {
    const withDefault = { ...config, defaultSteer: 'everyone' };
    const result = await detectChanges(preBuilt(), node, withDefault, scope());
    expect(result.architectChanges).toEqual(['steer']);
  });

  it("keeps a meta's own steer when defaultSteer is set", async () => {
    const withDefault = { ...config, defaultSteer: 'everyone' };
    const meta = preBuilt({ _steer: 'own' });
    const result = await detectChanges(meta, node, withDefault, scope());
    expect(result.architectChanges).toEqual([]);
  });

  it('rebuilds a pre-0.21 parent once when a child is newer (Decision 281)', async () => {
    writeMeta(child.ownerPath, { _content: 'child v2', _generatedAt: LATER });
    const result = await detectChanges(preBuilt(), node, config, scope());
    expect(result.baselines?.builder?.childContent).toEqual({
      [child.ownerPath]: EMPTY_HASH,
    });
    expect(result.builderChanges).toEqual(['childContent']);
  });

  it('counts a deleted cross-ref as a change (Decision 251(c))', async () => {
    const xref = `${dir}/xref`;
    writeMeta(xref, { _content: 'x', _generatedAt: BUILT });
    const meta = preBuilt({ _crossRefs: [xref] });
    const base = await detectChanges(meta, node, config, scope());
    expect(base.builderChanges).toEqual([]);

    rmSync(xref, { recursive: true });
    const result = await detectChanges(
      { ...meta, _inputs: base.baselines },
      node,
      config,
      scope(),
    );
    expect(result.builderChanges).toEqual(['crossRefContent']);
    expect(result.observed.crossRefContent).toEqual({ [xref]: EMPTY_HASH });
  });
});

describe('applyDetection', () => {
  it('writes the phase state, the baselines and a lifted rejection', async () => {
    const meta = preBuilt({ _feedback: 'kept' });
    const detection = await detectChanges(meta, node, config, scope());
    const lifted = {
      ...detection,
      phaseState: { architect: 'pending', builder: 'stale', critic: 'stale' },
      patch: { _error: undefined },
    } as const;
    const updated = applyDetection(meta, lifted);
    expect(updated._inputs).toEqual(detection.baselines);
    expect(updated._phaseState).toEqual(lifted.phaseState);
    expect(updated._feedback).toBe('kept');
    expect(JSON.parse(JSON.stringify(updated))).not.toHaveProperty('_error');
  });

  it('keeps the existing _inputs when no baseline was missing', () => {
    const inputs = {
      builder: { startedAt: BUILT, childContent: {}, crossRefContent: {} },
    };
    const updated = applyDetection(
      { _inputs: inputs },
      {
        phaseState: { architect: 'fresh', builder: 'fresh', critic: 'fresh' },
        architectChanges: [],
        builderChanges: [],
        lifted: false,
        patch: {},
        structureHash: 'S',
        baselines: undefined,
        observed: {
          structureHash: 'S',
          steer: '',
          crossRefs: '',
          childContent: {},
          crossRefContent: {},
          scopeEdited: false,
        },
      },
    );
    expect(updated._inputs).toBe(inputs);
  });
});
