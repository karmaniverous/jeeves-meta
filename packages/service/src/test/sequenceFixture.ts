/**
 * A meta on disk for the sequence runner's tests, run with a mock executor
 * that answers each spawn in turn. Test-only.
 *
 * @module test/sequenceFixture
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

import { type Mock, vi } from 'vitest';

import type {
  MetaExecutor,
  MetaSpawnResult,
  WatcherClient,
} from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import { normalizePath } from '../normalizePath.js';
import { runSequence } from '../orchestrator/index.js';
import type {
  SequenceDeps,
  SequenceResult,
} from '../orchestrator/sequenceTypes.js';
import type { QueueOrigin } from '../queue/index.js';
import { SequenceGuard } from '../queue/sequenceGuard.js';
import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';

type LogFn = MinimalLogger['warn'];

/** A logger whose calls can be inspected. */
export type SpyLogger = { [K in keyof MinimalLogger]: Mock<LogFn> };

/** One meta with one scope file, and the runner's dependencies. */
export interface SequenceFixture {
  /** The owner directory. */
  owner: string;
  /** The `.meta` directory. */
  metaPath: string;
  /** The scope files the watcher walks. */
  scope: string[];
  config: ServiceConfig;
  spawn: Mock<MetaExecutor['spawn']>;
  watcher: WatcherClient;
  guard: SequenceGuard;
  logger: SpyLogger;
  /** Read the stored `meta.json`. */
  stored: () => MetaJson;
  /** Replace the stored `meta.json`. */
  write: (meta: MetaJson) => void;
  /** Answer each spawn in turn with these outputs. */
  answer: (...outputs: string[]) => void;
  /** The task headers of the phases spawned, in order. */
  spawned: () => string[];
  /** Run the meta's sequence. */
  run: (
    origin?: QueueOrigin,
    deps?: Partial<SequenceDeps>,
  ) => Promise<SequenceResult>;
  cleanup: () => void;
}

/**
 * Create the fixture: an owner directory with `note.md` in scope and an
 * empty `meta.json`.
 *
 * @returns The fixture.
 */
export function makeSequenceFixture(): SequenceFixture {
  const dir = normalizePath(mkdtempSync(join(tmpdir(), 'sequence-')));
  const owner = `${dir}/owner`;
  const metaPath = `${owner}/.meta`;
  mkdirSync(metaPath, { recursive: true });
  writeFileSync(`${owner}/note.md`, 'source');
  const scope = [`${owner}/note.md`];
  const write = (meta: MetaJson) => {
    writeFileSync(`${metaPath}/meta.json`, JSON.stringify(meta));
  };
  write({});
  const spawn = vi.fn<MetaExecutor['spawn']>();
  const watcher: WatcherClient = {
    walk: vi.fn((globs: string[]) =>
      Promise.resolve(globs[0].endsWith('/.meta/meta.json') ? [] : scope),
    ),
    registerRules: vi.fn(),
  };
  const logger: SpyLogger = {
    debug: vi.fn<LogFn>(),
    info: vi.fn<LogFn>(),
    warn: vi.fn<LogFn>(),
    error: vi.fn<LogFn>(),
  };
  const guard = new SequenceGuard();
  const config = serviceConfigSchema.parse({
    watcherUrl: 'http://localhost:3456',
    gatewayUrl: 'http://127.0.0.1:18789',
    metaProperty: { _meta: 'current' },
  });

  return {
    owner,
    metaPath,
    scope,
    config,
    spawn,
    watcher,
    guard,
    logger,
    stored: () =>
      JSON.parse(readFileSync(`${metaPath}/meta.json`, 'utf8')) as MetaJson,
    write,
    answer: (...outputs) => {
      for (const output of outputs) {
        const result: MetaSpawnResult = { output, tokens: 10 };
        spawn.mockResolvedValueOnce(result);
      }
    },
    spawned: () =>
      spawn.mock.calls.map(
        ([task]) => /jeeves-meta · (\w+)/.exec(task)?.[1] ?? '?',
      ),
    run: (origin = 'scheduled', deps = {}) =>
      runSequence(
        { path: metaPath, origin },
        {
          config,
          executor: { spawn },
          watcher,
          guard,
          logger,
          ...deps,
        },
      ),
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
