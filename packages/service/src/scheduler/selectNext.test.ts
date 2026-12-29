/**
 * Tests for the choice of the next meta: one that keeps failing, or that
 * can't be scanned, never holds up the others.
 *
 * @module scheduler/selectNext.test
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaEntry } from '../discovery/listMetas.js';
import { normalizePath } from '../normalizePath.js';
import {
  makeFailingTestWatcher,
  makeTestWatcher,
} from '../routes/__testUtils.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { makeTestConfig } from '../test/testConfig.js';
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
const watcher = makeTestWatcher();
const logger = makeTestLogger();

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
  config = makeTestConfig();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('selectNext', () => {
  it(
    'ranks a meta whose last sequence failed last',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A meta that fails every time is tried first on every tick, so no other is ever rebuilt.',
      },
    },
    async () => {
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
    },
  );

  it(
    'falls back to Tier 1, with a warning, when Tier 2 fails',
    {
      meta: {
        harm: 'outage',
        catches:
          'One meta that cannot be scanned stops every scheduled rebuild.',
      },
    },
    async () => {
      const hit = entry('hit', changed());
      const other = entry('other', owed());
      const result = await selectNext([other, hit], {
        config,
        watcher: makeFailingTestWatcher(),
        logger,
      });
      expect(result.winner?.node.metaPath).toBe(other.path);
      // It may have written before failing: the caller refreshes its list.
      expect(result.wrote).toBe(true);
      expect(logger.warn).toHaveBeenCalledTimes(1);
    },
  );
});
