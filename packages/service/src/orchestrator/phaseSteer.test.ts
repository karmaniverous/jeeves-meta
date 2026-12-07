/**
 * The architect and critic prompts take the effective steer: the meta's own
 * `_steer`, else the service's `defaultSteer` (Decisions 221, 290).
 *
 * @module orchestrator/phaseSteer.test
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';

import type { MetaNode } from '../discovery/types.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaJson } from '../schema/index.js';
import type { PhaseConfig } from './phaseCommon.js';
import { runArchitect, runCritic } from './runPhase.js';

const config = {
  maxLines: 500,
  thinking: 'low',
  maxArchive: 20,
  defaultSteer: 'everyone',
} as PhaseConfig;

let dir: string;
let node: MetaNode;
let spawn: Mock<MetaExecutor['spawn']>;
let executor: MetaExecutor;
const watcher = {
  walk: vi.fn(() => Promise.resolve([])),
  registerRules: vi.fn(),
} as unknown as WatcherClient;

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'steer-')));
  node = {
    ownerPath: `${dir}/owner`,
    metaPath: `${dir}/owner/.meta`,
    treeDepth: 0,
    children: [],
    parent: null,
  };
  mkdirSync(node.metaPath, { recursive: true });
  writeFileSync(join(node.metaPath, 'meta.json'), '{}');
  spawn = vi.fn<MetaExecutor['spawn']>();
  executor = { spawn, aborted: false };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function architectTask(meta: MetaJson): Promise<string> {
  spawn.mockResolvedValue({ output: 'the brief', tokens: 1 });
  const owed = {
    architect: 'pending',
    builder: 'stale',
    critic: 'stale',
  } as const;
  await runArchitect(node, meta, owed, config, executor, watcher, 'S');
  return spawn.mock.calls[0][0];
}

describe('the prompts take the effective steer', () => {
  it('give a meta without its own steer defaultSteer', async () => {
    expect(await architectTask({})).toContain('## STEERING PROMPT\neveryone');
  });

  it("keep a meta's own steer over defaultSteer", async () => {
    const task = await architectTask({ _steer: 'own' });
    expect(task).toContain('## STEERING PROMPT\nown');
    expect(task).not.toContain('everyone');
  });

  it('treat a blank own steer as none', async () => {
    expect(await architectTask({ _steer: '  ' })).toContain(
      '## STEERING PROMPT\neveryone',
    );
  });

  it('give the critic the same steer', async () => {
    spawn.mockResolvedValue({ output: 'feedback', tokens: 1 });
    const owed = {
      architect: 'fresh',
      builder: 'fresh',
      critic: 'pending',
    } as const;
    await runCritic(
      node,
      { _content: 'c' },
      owed,
      config,
      executor,
      watcher,
      'S',
    );
    expect(spawn.mock.calls[0][0]).toContain('## STEERING PROMPT\neveryone');
  });
});
