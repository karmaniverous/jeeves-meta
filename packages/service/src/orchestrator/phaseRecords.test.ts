/**
 * The phase record writers (0.21.0 Dev Plan task 14): every spawned
 * architect attempt records `_inputs.architect`, every build records
 * `_inputs.builder`, and both times are taken before the scope walk.
 *
 * @module orchestrator/phaseRecords.test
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
import { EMPTY_HASH, hashCrossRefs, hashText } from '../inputs/hash.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaJson, PhaseState } from '../schema/index.js';
import type { PhaseConfig } from './phaseCommon.js';
import { runArchitect, runBuilder } from './runPhase.js';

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
  metaArchiveProperty: { _meta: 'archive' },
  defaultSteer: 'everyone',
  emptyBriefRetries: 3,
};

const architectOwed: PhaseState = {
  architect: 'pending',
  builder: 'stale',
  critic: 'stale',
};
const builderOwed: PhaseState = {
  architect: 'fresh',
  builder: 'pending',
  critic: 'stale',
};

let dir: string;
let node: MetaNode;
let walkedAt: number;
let watcher: WatcherClient;
let spawn: Mock<MetaExecutor['spawn']>;
let executor: MetaExecutor;

const stored = (): MetaJson =>
  JSON.parse(
    readFileSync(join(node.metaPath, 'meta.json'), 'utf8'),
  ) as MetaJson;

beforeEach(() => {
  dir = normalizePath(mkdtempSync(join(tmpdir(), 'records-')));
  const childOwner = `${dir}/owner/child`;
  mkdirSync(`${childOwner}/.meta`, { recursive: true });
  writeFileSync(
    `${childOwner}/.meta/meta.json`,
    JSON.stringify({ _content: 'child' }),
  );
  const child: MetaNode = {
    ownerPath: childOwner,
    metaPath: `${childOwner}/.meta`,
    treeDepth: 1,
    children: [],
    parent: null,
  };
  node = {
    ownerPath: `${dir}/owner`,
    metaPath: `${dir}/owner/.meta`,
    treeDepth: 0,
    children: [child],
    parent: null,
  };
  mkdirSync(node.metaPath, { recursive: true });
  writeFileSync(join(node.metaPath, 'meta.json'), '{}');
  walkedAt = 0;
  watcher = {
    walk: vi.fn(() => {
      // The walk takes time, so a time taken after it is later.
      walkedAt = Date.now();
      while (Date.now() < walkedAt + 2) {
        // spin
      }
      return Promise.resolve([]);
    }),
    registerRules: vi.fn(),
  };
  spawn = vi.fn<MetaExecutor['spawn']>();
  executor = { spawn, aborted: false };
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('runArchitect records _inputs.architect', () => {
  const meta: MetaJson = { _crossRefs: ['/nowhere'] };

  const expectRecord = (record: MetaJson['_inputs']) => {
    expect(record?.architect).toMatchObject({
      steer: hashText('everyone'),
      crossRefs: hashCrossRefs(['/nowhere']),
      childContent: { [node.children[0].ownerPath]: hashText('child') },
      crossRefContent: { '/nowhere': EMPTY_HASH },
    });
    expect(Date.parse(record!.architect!.attemptedAt)).toBeLessThanOrEqual(
      walkedAt,
    );
  };

  it('on success, with the effective steer and the time before the scope walk', async () => {
    spawn.mockResolvedValue({ output: 'the brief', tokens: 10 });
    const result = await runArchitect(
      node,
      meta,
      architectOwed,
      config,
      executor,
      watcher,
      'S',
    );
    expect(result.error).toBeUndefined();
    expectRecord(stored()._inputs);
    expect(stored()._builder).toBe('the brief');
  });

  it('on a failure after the session was spawned', async () => {
    spawn.mockRejectedValue(new Error('gateway down'));
    const result = await runArchitect(
      node,
      meta,
      architectOwed,
      config,
      executor,
      watcher,
      'S',
    );
    expect(result.error).toBeDefined();
    expect(stored()._phaseState?.architect).toBe('failed');
    expectRecord(stored()._inputs);
  });

  it('not when it failed before spawning a session', async () => {
    const onProgress = vi.fn(() => {
      throw new Error('reporter down');
    });
    await runArchitect(
      node,
      meta,
      architectOwed,
      config,
      executor,
      watcher,
      'S',
      onProgress,
    );
    expect(spawn).not.toHaveBeenCalled();
    expect(stored()._inputs).toBeUndefined();
  });

  it('keeps the builder record', async () => {
    const builder = {
      startedAt: '2026-12-01T00:00:00.000Z',
      childContent: {},
      crossRefContent: {},
    };
    spawn.mockResolvedValue({ output: 'the brief', tokens: 10 });
    await runArchitect(
      node,
      { ...meta, _inputs: { builder } },
      architectOwed,
      config,
      executor,
      watcher,
      'S',
    );
    expect(stored()._inputs?.builder).toEqual(builder);
  });
});

describe('runBuilder records _inputs.builder', () => {
  const meta: MetaJson = { _builder: 'the brief' };

  it('on a build, with the brief and the time before the scope walk', async () => {
    spawn.mockResolvedValue({ output: '{"_content":"built"}', tokens: 5 });
    await runBuilder(node, meta, builderOwed, config, executor, watcher, 'S');
    const record = stored()._inputs?.builder;
    expect(record).toMatchObject({
      brief: hashText('the brief'),
      childContent: { [node.children[0].ownerPath]: hashText('child') },
      crossRefContent: {},
    });
    expect(Date.parse(record!.startedAt)).toBeLessThanOrEqual(walkedAt);
    expect(stored()._content).toBe('built');
  });

  it('on a decline (ANNOUNCE_SKIP), keeping _content and the brief', async () => {
    spawn.mockResolvedValue({ output: 'ANNOUNCE_SKIP', tokens: 5 });
    const lastBuild = {
      startedAt: '2026-12-01T00:00:00.000Z',
      brief: hashText('the old brief'),
      childContent: {},
      crossRefContent: {},
    };
    const built: MetaJson = {
      ...meta,
      _builder: 'the old brief',
      _content: 'kept',
      _inputs: { builder: lastBuild },
    };
    // The write merges onto meta.json as stored (Decision 242).
    writeFileSync(join(node.metaPath, 'meta.json'), JSON.stringify(built));
    await runBuilder(node, built, builderOwed, config, executor, watcher, 'S');
    expect(stored()._content).toBe('kept');
    const record = stored()._inputs?.builder;
    // A decline is allowed only for the brief the last build ran with.
    expect(record?.brief).toBe(hashText('the old brief'));
    expect(record?.startedAt).not.toBe(lastBuild.startedAt);
    expect(record?.childContent).toEqual({
      [node.children[0].ownerPath]: hashText('child'),
    });
  });

  it('not on a failed build', async () => {
    spawn.mockResolvedValue({ output: 'not json', tokens: 5 });
    await runBuilder(node, meta, builderOwed, config, executor, watcher, 'S');
    expect(stored()._phaseState?.builder).toBe('failed');
    expect(stored()._inputs).toBeUndefined();
  });
});
