/**
 * Change detection end to end (#259, #171, #258; Decision 238): a change
 * invalidates the meta on its Tier 2 scan, the rebuild records its inputs,
 * and a later scan finds nothing.
 *
 * Real files in a temp dir; the executor answers each phase.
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

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { listMetas } from '../discovery/index.js';
import type { MetaExecutor, WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import { runSequence } from '../orchestrator/index.js';
import { buildPhaseCandidates } from '../phaseState/index.js';
import { SequenceGuard } from '../queue/sequenceGuard.js';
import type { ServiceConfig } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import { makeTestConfig } from '../test/testConfig.js';
import { scanTier2 } from './tier2.js';

let root: string;
let parent: string;
let child: string;
let xref: string;
let builds: number;
let task: string; // What the last build was asked to do.
let config: ServiceConfig;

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

const watcher: WatcherClient = {
  walk: vi.fn((globs: string[]) =>
    Promise.resolve(
      globs.flatMap((glob) => {
        const files = listFiles(
          glob.startsWith('**') ? root : glob.slice(0, glob.indexOf('/**')),
        );
        return glob.endsWith('/.meta/meta.json')
          ? files.filter((f) => f.endsWith('/.meta/meta.json'))
          : files;
      }),
    ),
  ),
  registerRules: vi.fn<WatcherClient['registerRules']>(),
};

const executor: MetaExecutor = {
  spawn: vi.fn<MetaExecutor['spawn']>((asked, opts) => {
    if (opts?.label === 'meta-architect') {
      return Promise.resolve({ output: 'the brief', tokens: 1 });
    }
    if (opts?.label === 'meta-builder') {
      builds++;
      task = asked;
      const output = JSON.stringify({ _content: `build ${builds.toString()}` });
      return Promise.resolve({ output, tokens: 1 });
    }
    return Promise.resolve({ output: 'feedback', tokens: 1 });
  }),
};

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

const deps = () => ({ config, watcher, logger: console });

/** Run the meta's sequence, as the queue would. */
async function rebuild(owner: string): Promise<string[]> {
  const result = await runSequence(
    { path: metaPath(owner), origin: 'scheduled' },
    { ...deps(), executor, guard: new SequenceGuard() },
  );
  return result.phases.map((p) => p.phase);
}

/** One Tier 2 scan of a meta, as the scheduler runs it on a tick. */
async function scan(owner: string) {
  const { entries } = await listMetas(config, watcher);
  const candidates = buildPhaseCandidates(
    entries.filter((e) => e.path === metaPath(owner)),
    config.architectEvery,
  );
  return (await scanTier2(candidates, deps())).hit;
}

/** Change a file's time to now, as an edit does. */
const touch = (file: string): void => {
  utimesSync(file, new Date(), new Date());
};

/** Let the clock move on, so later times are strictly later. */
const tick = () => new Promise((r) => setTimeout(r, 15));

beforeEach(async () => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'change-e2e-')));
  parent = `${root}/parent`;
  child = `${parent}/child`;
  xref = `${root}/xref`;
  builds = 0;
  config = makeTestConfig();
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
  await rebuild(parent);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

it(
  'rebuilds after an edit to a file in scope, then settles (#259)',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'An edited file is never noticed, or not named to the build, so the meta stays out of date.',
    },
  },
  async () => {
    await tick();
    touch(`${parent}/notes.md`);
    await tick();

    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    expect(task).toContain(`Delta files (1 changed):\n- ${parent}/notes.md`);
    expect(await scan(parent)).toBeNull();
  },
);

it(
  'rebuilds after a cross-ref changes, then settles (#171)',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A change to a cross-referenced meta is never noticed, or not given to the build, so the meta stays out of date.',
    },
  },
  async () => {
    patch(xref, { _content: 'xref v2' });
    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    expect(task).toContain('xref v2');
    expect(await scan(parent)).toBeNull();
  },
);

it(
  'finds nothing when a child is only looked at, or its files change',
  {
    meta: {
      harm: 'money',
      catches:
        'A parent is rebuilt every time a child is looked at or one of its files changes, before the child itself says anything new.',
    },
  },
  async () => {
    await tick();
    patch(child, { _generatedAt: new Date().toISOString() });
    writeFileSync(`${child}/child.md`, 'edited');
    expect(await scan(parent)).toBeNull();
  },
);

it(
  "rebuilds after a child's _content changes, then settles",
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A rebuilt child is never noticed, or not given to the build, so its parent stays out of date.',
    },
  },
  async () => {
    patch(child, { _content: 'child v2' });
    expect(await scan(parent)).toMatchObject({ phase: 'builder' });
    expect(await rebuild(parent)).toEqual(['builder', 'critic']);
    expect(task).toContain('child v2');
    expect(await scan(parent)).toBeNull();
  },
);

it(
  're-runs the architect once after a steer change, without looping (#258)',
  {
    meta: {
      harm: 'money',
      catches:
        'A changed steer runs the architect again on every tick, without end.',
    },
  },
  async () => {
    patch(parent, { _steer: 'focus on risks' });
    expect(await scan(parent)).toMatchObject({ phase: 'architect' });
    expect(await rebuild(parent)).toEqual(['architect', 'builder', 'critic']);
    expect(await scan(parent)).toBeNull();
  },
);

it(
  're-runs the architect once when defaultSteer is set',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A new defaultSteer never reaches the metas that are already built.',
    },
  },
  async () => {
    config.defaultSteer = 'everyone';
    expect(await scan(parent)).toMatchObject({ phase: 'architect' });
    expect(await rebuild(parent)).toEqual(['architect', 'builder', 'critic']);
    expect(await scan(parent)).toBeNull();
  },
);

it(
  'refreshes the brief once when it is due, then settles',
  {
    meta: {
      harm: 'money',
      catches:
        'After its first refresh a meta stays due for one, so it is rebuilt in full on every tick.',
    },
  },
  async () => {
    patch(parent, { _synthesisCount: config.architectEvery });
    expect(await rebuild(parent)).toEqual(['architect', 'builder', 'critic']);
    expect(await rebuild(parent)).toEqual([]);
    expect(await scan(parent)).toBeNull();
  },
);

it(
  'takes up a rejected meta when one of its files changes',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A meta that was given up after empty briefs is never tried again, whatever is written in its folder.',
    },
  },
  async () => {
    patch(parent, {
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: {
        step: 'architect',
        code: 'EMPTY_BRIEF_REJECTED',
        message: 'x',
      },
    });
    expect(await scan(parent)).toBeNull();
    await tick();
    touch(`${parent}/notes.md`);
    expect(await scan(parent)).toMatchObject({ phase: 'architect' });
  },
);
