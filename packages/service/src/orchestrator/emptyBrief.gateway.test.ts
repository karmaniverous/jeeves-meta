/**
 * The architect's empty brief end to end, through the real executor and a
 * fake gateway (0.21.0 Dev Plan task 32; #232; Decisions 224, 234, 236,
 * 265(a), 266(c)).
 *
 * @module orchestrator/emptyBrief.gateway.test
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

import type * as Jeeves from '@karmaniverous/jeeves';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@karmaniverous/jeeves', async (importOriginal) => ({
  ...(await importOriginal<typeof Jeeves>()),
  sleepAsync: () => new Promise<void>((r) => setTimeout(r, 0)),
}));

import { GatewayExecutor } from '../executor/index.js';
import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaJson } from '../schema/index.js';
import { installFakeGateway } from '../test/fakeGateway.js';
import { orchestratePhase } from './orchestratePhase.js';
import type { PhaseConfig } from './phaseCommon.js';

const baseConfig: PhaseConfig = {
  watcherUrl: 'http://localhost:3456',
  gatewayUrl: 'http://127.0.0.1:18789',
  architectEvery: 10,
  depthWeight: 0.5,
  maxArchive: 20,
  maxLines: 500,
  thinking: 'low',
  skipUnchanged: true,
  metaProperty: { _meta: 'current' },
};

let dir: string;
let owner: string;
let watcher: WatcherClient;
let executor: GatewayExecutor;

const stored = (): MetaJson =>
  JSON.parse(
    readFileSync(join(owner, '.meta', 'meta.json'), 'utf8'),
  ) as MetaJson;

/** The tasks the gateway was asked to spawn, by phase header. */
const spawnedPhases = (gateway: ReturnType<typeof installFakeGateway>) =>
  gateway.calls
    .filter((c) => c.tool === 'sessions_spawn')
    .map((c) => /jeeves-meta · (\w+)/.exec(c.args.task as string)?.[1]);

/** One orchestration of the meta against a gateway whose output is set. */
async function run(output: string, config: PhaseConfig = baseConfig) {
  const gateway = installFakeGateway({
    output,
    session: () => ({ status: 'done', totalTokens: 42 }),
  });
  const result = await orchestratePhase(
    config,
    executor,
    watcher,
    `${owner}/.meta`,
  );
  return { gateway, result };
}

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'empty-brief-')));
  owner = `${dir}/owner`;
  mkdirSync(`${owner}/.meta`, { recursive: true });
  writeFileSync(`${owner}/note.md`, 'source');
  writeFileSync(`${owner}/.meta/meta.json`, '{}');
  watcher = {
    walk: vi.fn().mockResolvedValue([`${owner}/note.md`]),
    registerRules: vi.fn(),
  };
  executor = new GatewayExecutor({
    pollIntervalMs: 1,
    stagingRetries: 0,
    workspaceDir: `${dir}/staging`,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe('an empty architect brief', () => {
  it('fails EMPTY_BRIEF, records _emptyBrief and the attempt, stores no brief', async () => {
    const { result } = await run(' \n\t ');

    expect(result.phaseResult?.error?.code).toBe('EMPTY_BRIEF');
    const meta = stored();
    expect(meta._builder).toBeUndefined();
    expect(meta._phaseState?.architect).toBe('failed');
    expect(meta._emptyBrief).toEqual({
      attempts: 1,
      outputChars: 4,
      tokens: 42,
    });
    expect(meta._error).toMatchObject({
      step: 'architect',
      code: 'EMPTY_BRIEF',
    });
    expect(meta._error?.message).toContain('4 characters, 42 tokens');
    expect(meta._error?.message).toContain('1 of 3');
    expect(meta._inputs?.architect?.attemptedAt).toBeDefined();
    expect(meta._structureHash).toEqual(expect.any(String));
  });

  it('is retried on the next run and rejected when attempts reach the limit', async () => {
    const config = { ...baseConfig, emptyBriefRetries: 2 };
    await run('', config);
    expect(stored()._error?.code).toBe('EMPTY_BRIEF');

    const second = await run('ANNOUNCE_SKIP', config);
    expect(spawnedPhases(second.gateway)).toEqual(['ARCHITECT']);
    expect(stored()._error?.code).toBe('EMPTY_BRIEF_REJECTED');
    expect(stored()._emptyBrief?.attempts).toBe(2);
    expect(stored()._error?.message).toContain('rejected');

    // Rejected: owes nothing, so nothing is spawned; the builder never ran.
    const third = await run('A brief', config);
    expect(third.result.executed).toBe(false);
    expect(spawnedPhases(third.gateway)).toEqual([]);
  });

  it('reads emptyBriefRetries when the brief is recorded (Decision 265(a))', async () => {
    await run('', { ...baseConfig, emptyBriefRetries: 5 });
    expect(stored()._error?.code).toBe('EMPTY_BRIEF');

    await run('', { ...baseConfig, emptyBriefRetries: 2 });
    expect(stored()._error?.code).toBe('EMPTY_BRIEF_REJECTED');
  });

  it('a non-empty brief clears _emptyBrief and the error', async () => {
    await run('');
    expect(stored()._emptyBrief).toBeDefined();

    const { gateway, result } = await run('A real brief');
    expect(spawnedPhases(gateway)).toEqual(['ARCHITECT']);
    // The returned meta drops the keys too, not only the file.
    const updated = result.phaseResult?.updatedMeta ?? {};
    expect('_emptyBrief' in updated || '_error' in updated).toBe(false);
    const meta = stored();
    expect(meta._builder).toBe('A real brief');
    expect(meta._emptyBrief).toBeUndefined();
    expect(meta._error).toBeUndefined();
    expect(meta._phaseState?.architect).toBe('fresh');
  });

  it('never runs the builder on an empty brief over an older one', async () => {
    writeFileSync(
      `${owner}/.meta/meta.json`,
      JSON.stringify({
        _builder: 'The old brief',
        _content: 'Old content',
        _phaseState: {
          architect: 'pending',
          builder: 'stale',
          critic: 'stale',
        },
      }),
    );
    await run('   ');
    expect(stored()._builder).toBe('The old brief');

    // The failed architect is retried, not the builder.
    const { gateway } = await run('   ');
    expect(spawnedPhases(gateway)).toEqual(['ARCHITECT']);
    expect(stored()._emptyBrief?.attempts).toBe(2);
  });
});
