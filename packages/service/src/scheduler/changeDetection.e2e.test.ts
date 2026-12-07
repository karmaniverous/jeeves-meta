/**
 * Service-level change detection (0.21.0 Dev Plan task 15; #259, #171,
 * #258; Decision 238): a change invalidates the meta on its Tier 2 scan,
 * the rebuild records its inputs, and a later scan finds nothing.
 *
 * Real files in a temp dir; the watcher walks them, the executor answers
 * each phase.
 *
 * @module scheduler/changeDetection.e2e.test
 */

import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildMinimalNode } from '../discovery/buildMinimalNode.js';
import { hashText } from '../inputs/hash.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import { orchestratePhase } from '../orchestrator/orchestratePhase.js';
import { resolvePhaseState } from '../phaseState/index.js';
import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { scanMeta } from './tier2.js';

let root: string;
let parent: string;
let child: string;
let xref: string;
let builds: number;
let config: ServiceConfig;
let firstBuild: string[];
let firstScan: unknown;

/** Every file under a directory, as normalized paths. */
function listFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile())
      .map((e) => normalizePath(join(e.parentPath, e.name)));
  } catch {
    return [];
  }
}

const watcher = {
  walk: vi.fn((globs: string[]) =>
    Promise.resolve(
      globs.flatMap((glob) => {
        const files = listFiles(glob.slice(0, glob.indexOf('/**')));
        return glob.endsWith('/.meta/meta.json')
          ? files.filter((f) => f.endsWith('/.meta/meta.json'))
          : files;
      }),
    ),
  ),
  registerRules: vi.fn(),
} as unknown as WatcherClient;

const executor = {
  aborted: false,
  spawn: vi.fn((_task: string, opts?: { label?: string }) => {
    if (opts?.label === 'meta-architect') {
      return Promise.resolve({ output: 'the brief', tokens: 1 });
    }
    if (opts?.label === 'meta-builder') {
      builds++;
      const output = JSON.stringify({ _content: `build ${builds.toString()}` });
      return Promise.resolve({ output, tokens: 1 });
    }
    return Promise.resolve({ output: 'feedback', tokens: 1 });
  }),
} as unknown as MetaExecutor;

const metaPath = (owner: string) => `${owner}/.meta`;
const read = (owner: string): MetaJson =>
  JSON.parse(readFileSync(`${metaPath(owner)}/meta.json`, 'utf8')) as MetaJson;
const write = (owner: string, meta: MetaJson): void => {
  mkdirSync(metaPath(owner), { recursive: true });
  writeFileSync(`${metaPath(owner)}/meta.json`, JSON.stringify(meta));
};
const patch = (owner: string, fields: MetaJson): void => {
  write(owner, { ...read(owner), ...fields });
};

/** Run every phase the meta owes, as the queue would. */
async function rebuild(owner: string): Promise<string[]> {
  const ran: string[] = [];
  for (let i = 0; i < 4; i++) {
    if (!resolvePhaseState(read(owner), config).owedPhase) break;
    const result = await orchestratePhase(
      config,
      executor,
      watcher,
      metaPath(owner),
    );
    if (result.phase) ran.push(result.phase);
  }
  return ran;
}

/** One Tier 2 scan of a meta, persisting what it finds. */
async function scan(owner: string) {
  const node = await buildMinimalNode(metaPath(owner), watcher);
  return scanMeta(node, { config, watcher, logger: console });
}

/** Let the clock move on, so later times are strictly later. */
const tick = () => new Promise((r) => setTimeout(r, 15));

beforeEach(async () => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'change-e2e-')));
  parent = `${root}/parent`;
  child = `${parent}/child`;
  xref = `${root}/xref`;
  builds = 0;
  config = serviceConfigSchema.parse({
    watcherUrl: 'http://127.0.0.1:1',
    metaProperty: {},
    metaArchiveProperty: {},
  });
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  mkdirSync(child, { recursive: true });
  writeFileSync(`${parent}/notes.md`, 'notes');
  writeFileSync(`${child}/child.md`, 'child notes');
  write(child, {
    _content: 'child v1',
    _generatedAt: new Date().toISOString(),
  });
  write(xref, { _content: 'xref v1' });
  write(parent, { _crossRefs: [xref] });
  await tick();
  firstBuild = await rebuild(parent);
  firstScan = await scan(parent);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('Tier 2 change detection, end to end', () => {
  it('builds a new meta in full, then finds nothing to do', () => {
    expect(firstBuild).toEqual(['architect', 'builder', 'critic']);
    expect(firstScan).toBeNull();
  });

  it('rebuilds after an edit to a file in scope, then settles (#259)', async () => {
    await tick();
    const edited = new Date();
    utimesSync(`${parent}/notes.md`, edited, edited);
    await tick();

    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(read(parent)._phaseState?.builder).toBe('pending');
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    const startedAt = Date.parse(read(parent)._inputs!.builder!.startedAt);
    expect(startedAt).toBeGreaterThan(edited.getTime());
    expect(await scan(parent)).toBeNull();
  });

  it('rebuilds after a cross-ref changes, then settles (#171)', async () => {
    patch(xref, { _content: 'xref v2' });
    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    expect(read(parent)._inputs?.builder?.crossRefContent).toEqual({
      [xref]: hashText('xref v2'),
    });
    expect(await scan(parent)).toBeNull();
  });

  it("rebuilds after a child's _content changes, but not after its bookkeeping", async () => {
    patch(child, { _generatedAt: new Date().toISOString() });
    expect(await scan(parent)).toBeNull();

    patch(child, { _content: 'child v2' });
    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    expect(await scan(parent)).toBeNull();
  });

  it('re-runs the architect once after a steer change, without looping (#258)', async () => {
    patch(parent, { _steer: 'focus on risks' });
    expect(await scan(parent)).toMatchObject({ phase: 'architect' });
    expect(await rebuild(parent)).toEqual(['architect', 'builder', 'critic']);
    expect(read(parent)._inputs?.architect?.steer).toBe(
      hashText('focus on risks'),
    );
    expect(await scan(parent)).toBeNull();
    expect(await scan(parent)).toBeNull();
  });

  it('re-runs the architect once when defaultSteer is set', async () => {
    config.defaultSteer = 'everyone';
    expect(await scan(parent)).toMatchObject({ phase: 'architect' });
    expect(await rebuild(parent)).toEqual(['architect', 'builder', 'critic']);
    expect(await scan(parent)).toBeNull();
  });
});
