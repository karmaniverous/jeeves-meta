/**
 * Unit tests for the computeInvalidation wrapper: change detection, then
 * the owed-phase rule, in the shape `/preview` and `POST /synthesize` use.
 * The comparisons themselves are tested in assessChanges.test.ts and
 * detectChanges.test.ts.
 *
 * @module phaseState/invalidate.test
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import { hashCrossRefs, hashText } from '../inputs/hash.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaInputs, MetaJson, PhaseState } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { computeInvalidation } from './invalidate.js';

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

const run = (meta: MetaJson, scope = SCOPE) =>
  computeInvalidation(meta, scope, config, node);

describe('computeInvalidation', () => {
  it('leaves a fully fresh meta fresh when nothing changed', async () => {
    const result = await run(built());
    expect(result.phaseState).toEqual(fresh);
    expect(result.architectInvalidators).toEqual([]);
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

  it('reports detected changes and the rule reasons together', async () => {
    const meta = built({
      _steer: 'new',
      _crossRefs: ['/x'],
      _synthesisCount: 10,
    });
    const result = await run(meta, [...SCOPE, '/nowhere/b.md']);
    expect(result.architectInvalidators).toEqual([
      'structureHash',
      'steer',
      '_crossRefs',
    ]);
    expect(result.inputStatus.steerChanged).toBe(true);
    expect(result.inputStatus.crossRefsDeclChanged).toBe(true);
    expect(result.phaseState).toEqual({
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    });
  });

  it('reports architectEvery from the rule when nothing was detected', async () => {
    const result = await run(built({ _synthesisCount: 10 }));
    expect(result.architectInvalidators).toEqual(['architectEvery']);
    expect(result.phaseState.architect).toBe('pending');
  });

  it('reports firstRun for a meta with no brief', async () => {
    const result = await run({ _structureHash: computeStructureHash(SCOPE) });
    expect(result.architectInvalidators).toEqual(['firstRun']);
    expect(result.phaseState.architect).toBe('pending');
  });

  it('keeps a failed phase failed: actors save it, the rule retries on read', async () => {
    const failed: PhaseState = {
      architect: 'fresh',
      builder: 'failed',
      critic: 'stale',
    };
    const result = await run(built({ _phaseState: failed }));
    expect(result.phaseState).toEqual(failed);
    expect(result.architectInvalidators).toEqual([]);
  });

  it('applies Tier 1 over a failed builder without retrying it', async () => {
    const meta = built({
      _builder: ' ',
      _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
    });
    expect((await run(meta)).phaseState).toEqual({
      architect: 'pending',
      builder: 'failed',
      critic: 'stale',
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
    expect(result.inputStatus.crossRefContentChanged).toBe(true);
    expect(result.architectInvalidators).toEqual([]);
    expect(result.phaseState.builder).toBe('pending');
  });

  it('reports stale prompt snapshots without invalidating (#163)', async () => {
    const result = await run(
      built({ _architect: 'old architect', _critic: 'old critic' }),
    );
    expect(result.inputStatus.architectChanged).toBe(true);
    expect(result.inputStatus.criticChanged).toBe(true);
    expect(result.phaseState).toEqual(fresh);
  });

  it('treats matching or absent prompt snapshots as current', async () => {
    const result = await run(
      built({ _architect: 'default-architect-prompt', _critic: undefined }),
    );
    expect(result.inputStatus.architectChanged).toBe(false);
    expect(result.inputStatus.criticChanged).toBe(false);
  });

  it('persists nothing', async () => {
    mkdirSync(node.metaPath, { recursive: true });
    const path = join(node.metaPath, 'meta.json');
    const meta = built({ _inputs: undefined, _steer: 'changed' });
    writeFileSync(path, JSON.stringify(meta));
    const result = await run(meta);
    expect(result.detection.baselines).toBeDefined();
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(meta);
  });
});
