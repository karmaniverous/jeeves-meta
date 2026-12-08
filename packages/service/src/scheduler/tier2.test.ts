/**
 * The scheduler's Tier 2 pass (0.21.0 Dev Plan task 15): which metas it
 * scans, and what it persists.
 *
 * @module scheduler/tier2.test
 */

import {
  existsSync,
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
import type { WatcherClient } from '../interfaces/index.js';
import { acquireLock, releaseLock } from '../lock.js';
import { normalizePath } from '../normalizePath.js';
import type { PhaseCandidateInput } from '../phaseState/index.js';
import { resolvePhaseState } from '../phaseState/index.js';
import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { scanMeta, scanTier2 } from './tier2.js';

const OLD = '2026-01-01T00:00:00.000Z';
const EMPTY = computeStructureHash([]);
const fresh = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
} as const;

let dir: string;
let config: ServiceConfig;
const watcher = {
  walk: vi.fn(() => Promise.resolve([])),
  registerRules: vi.fn(),
} as unknown as WatcherClient;
const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };

function meta(name: string, value: MetaJson): PhaseCandidateInput {
  const ownerPath = `${dir}/${name}`;
  const node: MetaNode = {
    ownerPath,
    metaPath: `${ownerPath}/.meta`,
    treeDepth: 0,
    children: [],
    parent: null,
  };
  mkdirSync(node.metaPath, { recursive: true });
  writeFileSync(`${node.metaPath}/meta.json`, JSON.stringify(value));
  return {
    node,
    meta: value,
    phaseState: resolvePhaseState(value, config).phaseState,
    actualStaleness: Date.now() - Date.parse(value._generatedAt ?? OLD),
    locked: false,
    disabled: false,
  };
}

const read = (c: PhaseCandidateInput): MetaJson =>
  JSON.parse(readFileSync(`${c.node.metaPath}/meta.json`, 'utf8')) as MetaJson;

const built = (overrides: MetaJson = {}): MetaJson => ({
  _content: 'content',
  _builder: 'brief',
  _feedback: 'ok',
  _generatedAt: OLD,
  _structureHash: EMPTY,
  _phaseState: fresh,
  ...overrides,
});

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'tier2-')));
  config = serviceConfigSchema.parse({
    watcherUrl: 'http://127.0.0.1:1',
    metaProperty: {},
    metaArchiveProperty: {},
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (candidates: PhaseCandidateInput[]) =>
  scanTier2(candidates, { config, watcher, logger });

describe('scanTier2', () => {
  it('persists baselines and bumps _generatedAt on a quiet pre-0.21 meta', async () => {
    const quiet = meta('quiet', built());
    expect(await run([quiet])).toEqual({
      hit: null,
      hitMeta: null,
      wrote: true,
      timedOut: false,
    });
    const after = read(quiet);
    expect(after._inputs?.architect?.attemptedAt).toBe(OLD);
    expect(after._inputs?.builder?.startedAt).toBe(OLD);
    expect(Date.parse(after._generatedAt!)).toBeGreaterThan(Date.parse(OLD));
  });

  it('persists the invalidation it finds and keeps _generatedAt', async () => {
    const changed = meta('changed', built({ _structureHash: 'other' }));
    const { hit } = await run([changed]);
    expect(hit).toEqual({
      path: changed.node.metaPath,
      phase: 'architect',
      band: 3,
    });
    const after = read(changed);
    expect(after._phaseState?.architect).toBe('pending');
    expect(after._structureHash).toBe(EMPTY);
    expect(after._generatedAt).toBe(OLD);
  });

  it('stops at the first meta that owes a phase, stalest first', async () => {
    const newer = meta(
      'newer',
      built({ _generatedAt: '2026-06-01T00:00:00.000Z', _structureHash: 'x' }),
    );
    const older = meta('older', built({ _structureHash: 'x' }));
    const { hit } = await run([newer, older]);
    expect(hit?.path).toBe(older.node.metaPath);
    expect(read(newer)._phaseState).toEqual(fresh);
  });

  it('scans at most tier2ScanLimit metas', async () => {
    config.tier2ScanLimit = 1;
    const first = meta('first', built());
    const second = meta(
      'second',
      built({ _generatedAt: '2026-02-01T00:00:00.000Z' }),
    );
    await run([first, second]);
    expect(read(first)._inputs).toBeDefined();
    expect(read(second)._inputs).toBeUndefined();
  });

  it('skips a meta whose lock is held', async () => {
    const locked = meta('locked', built({ _structureHash: 'x' }));
    acquireLock(locked.node.metaPath);
    try {
      expect(await run([locked])).toEqual({
        hit: null,
        hitMeta: null,
        wrote: false,
        timedOut: false,
      });
    } finally {
      releaseLock(locked.node.metaPath);
    }
  });

  it('scans a rejected meta and persists the lifted rejection (Decision 244)', async () => {
    const rejected = meta('rejected', {
      _generatedAt: OLD,
      _structureHash: 'old structure',
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'm' },
      _emptyBrief: { attempts: 3, outputChars: 0 },
    });
    const { hit } = await run([rejected]);
    expect(hit?.phase).toBe('architect');
    const after = read(rejected);
    expect(after._error).toBeUndefined();
    expect(after._emptyBrief).toBeUndefined();
    expect(after._phaseState?.architect).toBe('pending');
  });

  it('leaves a meta that owes a phase to Tier 1', async () => {
    const owed = meta(
      'owed',
      built({ _phaseState: { ...fresh, critic: 'pending' } }),
    );
    expect(await run([owed])).toEqual({
      hit: null,
      hitMeta: null,
      wrote: false,
      timedOut: false,
    });
  });
});

describe('scanMeta', () => {
  it('persists under the lock, leaving none behind', async () => {
    const changed = meta('changed', built({ _structureHash: 'x' }));
    const hit = await scanMeta(changed.node, { config, watcher, logger });
    expect(hit?.phase).toBe('architect');
    expect(read(changed)._phaseState?.architect).toBe('pending');
    expect(existsSync(`${changed.node.metaPath}/.lock`)).toBe(false);
  });

  it('skips a meta whose lock is held, writing nothing', async () => {
    const locked = meta('locked', built({ _structureHash: 'x' }));
    acquireLock(locked.node.metaPath);
    try {
      expect(
        await scanMeta(locked.node, { config, watcher, logger }),
      ).toBeNull();
      expect(read(locked)._phaseState).toEqual(fresh);
    } finally {
      releaseLock(locked.node.metaPath);
    }
  });
});
