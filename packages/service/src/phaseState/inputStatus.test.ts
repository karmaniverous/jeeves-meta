/**
 * Unit tests for `inputStatusOf`: `/preview`'s input flags from what change
 * detection found (Decision 259). The comparisons themselves are tested in
 * assessChanges.test.ts and detectChanges.test.ts.
 *
 * @module phaseState/inputStatus.test
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import { hashCrossRefs, hashText } from '../inputs/hash.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaInputs, MetaJson, PhaseState } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { detectChanges } from './detectChanges.js';
import { inputStatusOf } from './inputStatus.js';

vi.mock('../prompts/index.js', () => ({
  getDefaultArchitectPrompt: () => 'default-architect-prompt',
  getDefaultCriticPrompt: () => 'default-critic-prompt',
}));

const T = '2026-12-01T00:00:00.000Z';
const SCOPE = ['/nowhere/a.md'];
const config = { architectEvery: 10, skipUnchanged: true };
const fresh: PhaseState = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
};

const inputs = (steer?: string, refs?: string[]): MetaInputs => ({
  architect: {
    steer: hashText(steer),
    crossRefs: hashCrossRefs(refs),
    attemptedAt: T,
    childContent: {},
    crossRefContent: {},
  },
  builder: { startedAt: T, childContent: {}, crossRefContent: {} },
});

const built = (overrides: MetaJson = {}): MetaJson => ({
  _content: 'content',
  _builder: 'brief',
  _feedback: 'ok',
  _generatedAt: T,
  _structureHash: computeStructureHash(SCOPE),
  _phaseState: fresh,
  _inputs: inputs(),
  ...overrides,
});

let dir: string;
let node: MetaNode;

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'invalidate-')));
  node = {
    ownerPath: `${dir}/owner`,
    metaPath: `${dir}/owner/.meta`,
    treeDepth: 0,
    children: [],
    parent: null,
  };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = async (meta: MetaJson, scope = SCOPE) => {
  const detection = await detectChanges(meta, node, config, scope);
  return { detection, inputStatus: inputStatusOf(meta, detection) };
};

describe('inputStatusOf', () => {
  it('reports nothing when nothing changed', async () => {
    const result = await run(built());
    expect(result.inputStatus).toEqual({
      structureHash: computeStructureHash(SCOPE),
      steerChanged: false,
      architectChanged: false,
      criticChanged: false,
      crossRefsDeclChanged: false,
      crossRefContentChanged: false,
      scopeEdited: false,
      childContentChanged: false,
    });
  });

  it('reports an own-file edit and a child content change', async () => {
    const file = `${dir}/owner/edited.md`;
    mkdirSync(`${dir}/owner/child/.meta`, { recursive: true });
    writeFileSync(file, 'edited after the last build');
    writeFileSync(
      `${dir}/owner/child/.meta/meta.json`,
      JSON.stringify({ _content: 'v2' }),
    );
    const child: MetaNode = {
      ownerPath: `${dir}/owner/child`,
      metaPath: `${dir}/owner/child/.meta`,
      treeDepth: 1,
      children: [],
      parent: node,
    };
    node.children.push(child);
    const meta = built({
      _structureHash: computeStructureHash([file]),
      _inputs: {
        ...inputs(),
        builder: {
          startedAt: T,
          childContent: { [child.ownerPath]: hashText('v1') },
          crossRefContent: {},
        },
      },
    });
    const { inputStatus } = await run(meta, [file]);
    expect(inputStatus.scopeEdited).toBe(true);
    expect(inputStatus.childContentChanged).toBe(true);
    expect(inputStatus.crossRefContentChanged).toBe(false);
  });

  it('reports steer and _crossRefs declaration changes', async () => {
    const meta = built({
      _steer: 'new',
      _crossRefs: ['/x'],
      _synthesisCount: 10,
    });
    const result = await run(meta, [...SCOPE, '/nowhere/b.md']);
    expect(result.inputStatus).toMatchObject({
      structureHash: computeStructureHash([...SCOPE, '/nowhere/b.md']),
      steerChanged: true,
      crossRefsDeclChanged: true,
    });
  });

  it('reports a cross-ref content change', async () => {
    const xref = `${dir}/xref`;
    mkdirSync(`${xref}/.meta`, { recursive: true });
    writeFileSync(
      `${xref}/.meta/meta.json`,
      JSON.stringify({ _content: 'v2' }),
    );
    const meta = built({
      _crossRefs: [xref],
      _inputs: {
        ...inputs(undefined, [xref]),
        builder: {
          startedAt: T,
          childContent: {},
          crossRefContent: { [xref]: hashText('v1') },
        },
      },
    });
    const result = await run(meta);
    expect(result.inputStatus).toMatchObject({
      crossRefContentChanged: true,
      childContentChanged: false,
      steerChanged: false,
    });
  });

  it('reports stale prompt snapshots without invalidating (#163)', async () => {
    const result = await run(
      built({ _architect: 'old architect', _critic: 'old critic' }),
    );
    expect(result.inputStatus.architectChanged).toBe(true);
    expect(result.inputStatus.criticChanged).toBe(true);
    expect(result.detection.phaseState).toEqual(fresh);
  });

  it('treats matching or absent prompt snapshots as current', async () => {
    const result = await run(
      built({ _architect: 'default-architect-prompt', _critic: undefined }),
    );
    expect(result.inputStatus.architectChanged).toBe(false);
    expect(result.inputStatus.criticChanged).toBe(false);
  });
});
