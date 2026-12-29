/**
 * Test for the scheduler's change scan: a meta found unchanged goes to the
 * back of the line.
 *
 * @module scheduler/tier2.test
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import { normalizePath } from '../normalizePath.js';
import type { PhaseCandidateInput } from '../phaseState/index.js';
import { resolvePhaseState } from '../phaseState/index.js';
import { makeTestWatcher } from '../routes/__testUtils.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { computeStructureHash } from '../structureHash.js';
import { makeTestLogger } from '../test/spyLogger.js';
import { makeTestConfig } from '../test/testConfig.js';
import { scanTier2 } from './tier2.js';

const OLD = '2026-01-01T00:00:00.000Z';
const EMPTY = computeStructureHash([]);
const fresh = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
} as const;

let dir: string;
let config: ServiceConfig;
const watcher = makeTestWatcher();
const logger = makeTestLogger();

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
  config = makeTestConfig();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (candidates: PhaseCandidateInput[]) =>
  scanTier2(candidates, { config, watcher, logger });

describe('scanTier2', () => {
  it(
    'persists baselines and bumps _generatedAt on a quiet pre-0.21 meta',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'With more metas than the scan limit the same ones are checked every time, and changes to the rest are never noticed.',
      },
    },
    async () => {
      config.tier2ScanLimit = 1;
      const newer = meta(
        'newer',
        built({ _generatedAt: '2026-02-01T00:00:00.000Z' }),
      );
      const quiet = meta('quiet', built());
      expect(await run([newer, quiet])).toEqual({
        hit: null,
        hitMeta: null,
        wrote: true,
        timedOut: false,
      });
      const after = read(quiet);
      expect(after._inputs?.architect?.attemptedAt).toBe(OLD);
      expect(after._inputs?.builder?.startedAt).toBe(OLD);
      expect(Date.parse(after._generatedAt!)).toBeGreaterThan(Date.parse(OLD));
    },
  );
});
