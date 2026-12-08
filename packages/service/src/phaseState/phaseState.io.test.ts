/**
 * Phase-state machine I/O integration tests (Tasks #14-17): a phase's
 * lock-staged write persists `_phaseState`, and the critic reports a
 * completed cycle, which the sequence runner counts and archives (0.21.0
 * Dev Plan task 39; see `orchestrator/runSequence.cycle.test.ts`).
 *
 * @module phaseState/phaseState.io.test
 */

import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import { acquireLock, releaseLock } from '../lock.js';
import type { PhaseConfig } from '../orchestrator/phaseCommon.js';
import { runArchitect, runCritic } from '../orchestrator/runPhase.js';
import type { MetaJson, PhaseState } from '../schema/meta.js';

const config: PhaseConfig = {
  watcherUrl: 'http://localhost:3456',
  gatewayUrl: 'http://127.0.0.1:18789',
  architectEvery: 10,
  depthWeight: 0.5,
  maxArchive: 20,
  maxLines: 500,
  thinking: 'low',
  skipUnchanged: true,
  metaProperty: { _meta: 'current' },
  emptyBriefRetries: 3,
};

describe('I/O integration (Tasks #14-17)', () => {
  let testRoot: string;
  let metaPath: string;
  let node: MetaNode;
  let watcher: WatcherClient;

  const onDisk = (): MetaJson =>
    JSON.parse(readFileSync(join(metaPath, 'meta.json'), 'utf8')) as MetaJson;
  const executor = (output: string): MetaExecutor => ({
    spawn: vi.fn().mockResolvedValue({ output, tokens: 100 }),
  });

  beforeEach(() => {
    testRoot = join(
      tmpdir(),
      `jeeves-phase-io-${String(Date.now())}-${Math.random().toString(36).slice(2)}`,
    );
    metaPath = join(testRoot, 'owner', '.meta');
    mkdirSync(metaPath, { recursive: true });
    node = {
      metaPath,
      ownerPath: join(testRoot, 'owner'),
      treeDepth: 0,
      children: [],
      parent: null,
    };
    watcher = {
      walk: vi.fn().mockResolvedValue([]),
      registerRules: vi.fn().mockResolvedValue(undefined),
    };
  });

  afterEach(() => {
    releaseLock(metaPath);
    rmSync(testRoot, { recursive: true, force: true });
  });

  it('lock-staged writes persist _phaseState to meta.json on disk', async () => {
    const meta: MetaJson = { _id: '550e8400-e29b-41d4-a716-446655440000' };
    writeFileSync(join(metaPath, 'meta.json'), JSON.stringify(meta, null, 2));
    acquireLock(metaPath);
    const ps: PhaseState = {
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    };

    const result = await runArchitect(
      node,
      meta,
      ps,
      config,
      executor('Test architect brief for builder'),
      watcher,
      'hash123',
    );

    expect(result.executed).toBe(true);
    expect(result.phaseState.architect).toBe('fresh');
    expect(onDisk()._phaseState).toEqual({
      architect: 'fresh',
      builder: 'pending',
      critic: 'stale',
    });
    // The staged copy is what was written.
    expect(JSON.parse(readFileSync(join(metaPath, '.lock'), 'utf8'))).toEqual(
      onDisk(),
    );
  });

  it('the critic reports a completed cycle and leaves counting to the runner', async () => {
    const meta: MetaJson = {
      _id: '550e8400-e29b-41d4-a716-446655440000',
      _builder: 'brief',
      _content: 'content',
      _generatedAt: new Date().toISOString(),
      _synthesisCount: 3,
    };
    writeFileSync(join(metaPath, 'meta.json'), JSON.stringify(meta, null, 2));
    acquireLock(metaPath);
    const ps: PhaseState = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'pending',
    };

    const result = await runCritic(
      node,
      meta,
      ps,
      config,
      executor('Critic feedback here.'),
      watcher,
      'hash',
    );

    expect(result.cycleComplete).toBe(true);
    expect(onDisk()._feedback).toBe('Critic feedback here.');
    expect(onDisk()._synthesisCount).toBe(3);
    expect(existsSync(join(metaPath, 'archive'))).toBe(false);
  });
});
