/**
 * Tests for the selection function (0.21.0 Dev Plan task 19): Tier 2
 * first, its hit ranked by Tier 1 with every owed meta, failed metas last,
 * the dry run and the deadline.
 *
 * @module scheduler/selectNext.test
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

import type { MetaEntry } from '../discovery/listMetas.js';
import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { selectNext } from './selectNext.js';

const OLD = '2026-01-01T00:00:00.000Z';
const NEWER = '2026-06-01T00:00:00.000Z';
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

/** Write a meta and return its list entry. */
function entry(name: string, meta: MetaJson): MetaEntry {
  const ownerPath = `${dir}/${name}`;
  const metaPath = `${ownerPath}/.meta`;
  mkdirSync(metaPath, { recursive: true });
  writeFileSync(`${metaPath}/meta.json`, JSON.stringify(meta));
  return {
    path: metaPath,
    depth: 0,
    emphasis: 1,
    stalenessSeconds: (Date.now() - Date.parse(meta._generatedAt ?? OLD)) / 1e3,
    lastSynthesized: meta._generatedAt ?? null,
    hasError: Boolean(meta._error),
    locked: false,
    disabled: false,
    architectTokens: null,
    builderTokens: null,
    criticTokens: null,
    children: 0,
    node: { ownerPath, metaPath, treeDepth: 0, children: [], parent: null },
    meta,
  };
}

const read = (e: MetaEntry): MetaJson =>
  JSON.parse(readFileSync(`${e.path}/meta.json`, 'utf8')) as MetaJson;

/** A fully fresh, built meta whose structure changed: a Tier 2 hit. */
const changed = (): MetaJson => ({
  _content: 'c',
  _builder: 'b',
  _generatedAt: OLD,
  _structureHash: 'old structure',
  _phaseState: fresh,
});

/** A meta that owes the architect (Tier 1), newer than `changed`. */
const owed = (overrides: MetaJson = {}): MetaJson => ({
  _generatedAt: NEWER,
  ...overrides,
});

const deps = () => ({ config, watcher, logger });

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'select-')));
  config = serviceConfigSchema.parse({
    watcherUrl: 'http://127.0.0.1:1',
    gatewayUrl: 'http://127.0.0.1:1',
    metaProperty: {},
    metaArchiveProperty: {},
  });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('selectNext', () => {
  it('ranks the Tier 2 hit with every owed meta, and persists it', async () => {
    const hit = entry('hit', changed());
    const other = entry('other', owed());
    const result = await selectNext([other, hit], deps());
    expect(result.winner?.node.metaPath).toBe(hit.path);
    expect(result.winner?.owedPhase).toBe('architect');
    expect(result).toMatchObject({ wrote: true, timedOut: false });
    expect(read(hit)._phaseState?.architect).toBe('pending');
    expect(read(hit)._structureHash).toBe(computeStructureHash([]));
  });

  it('persists nothing on a dry run, with the same answer', async () => {
    const hit = entry('hit', changed());
    const other = entry('other', owed());
    const result = await selectNext([other, hit], deps(), { dryRun: true });
    expect(result.winner?.node.metaPath).toBe(hit.path);
    expect(result.winner?.phaseState.architect).toBe('pending');
    expect(result.wrote).toBe(false);
    expect(read(hit)).toEqual(changed());
  });

  it('selects from Tier 1 alone when told to skip Tier 2 (264)', async () => {
    const hit = entry('hit', changed());
    const other = entry('other', owed());
    const result = await selectNext([other, hit], deps(), { skipTier2: true });
    expect(result.winner?.node.metaPath).toBe(other.path);
    expect(result.wrote).toBe(false);
    expect(read(hit)).toEqual(changed());
  });

  it('returns the Tier 1 answer once the deadline passes', async () => {
    const hit = entry('hit', changed());
    const other = entry('other', owed());
    const result = await selectNext([other, hit], deps(), {
      deadline: 1000,
      now: () => 1000,
    });
    expect(result.winner?.node.metaPath).toBe(other.path);
    expect(result).toMatchObject({ wrote: false, timedOut: true });
    expect(read(hit)).toEqual(changed());
  });

  it('scans until the deadline, then stops', async () => {
    const quiet = { ...changed(), _structureHash: computeStructureHash([]) };
    const first = entry('first', quiet);
    const scanned = entry('scanned', quiet);
    const late = entry('late', { ...changed(), _generatedAt: NEWER });
    let clock = 0;
    const result = await selectNext([first, scanned, late], deps(), {
      deadline: 2,
      now: () => clock++,
    });
    expect(result.timedOut).toBe(true);
    expect(read(first)._inputs).toBeDefined();
    expect(read(scanned)._inputs).toBeDefined();
    expect(read(late)).toEqual({ ...changed(), _generatedAt: NEWER });
  });

  it('ranks a meta whose last sequence failed last', async () => {
    const error = { step: 'critic' as const, code: 'X', message: 'm' };
    const failed = entry('failed', {
      ...changed(),
      _structureHash: computeStructureHash([]),
      _phaseState: { ...fresh, critic: 'failed' },
      _error: error,
    });
    const other = entry('other', owed());
    const { winner } = await selectNext([failed, other], deps());
    expect(winner?.node.metaPath).toBe(other.path);
  });

  it('answers null when nothing is owed or detected', async () => {
    const quiet = entry('quiet', {
      ...changed(),
      _structureHash: computeStructureHash([]),
    });
    expect((await selectNext([quiet], deps())).winner).toBeNull();
  });

  it('falls back to Tier 1, with a warning, when Tier 2 fails', async () => {
    const hit = entry('hit', changed());
    const other = entry('other', owed());
    const failing = {
      ...watcher,
      walk: vi.fn(() => Promise.reject(new Error('watcher down'))),
    } as unknown as WatcherClient;
    logger.warn.mockClear();
    const result = await selectNext([other, hit], {
      config,
      watcher: failing,
      logger,
    });
    expect(result.winner?.node.metaPath).toBe(other.path);
    // It may have written before failing: the caller refreshes its list.
    expect(result.wrote).toBe(true);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
