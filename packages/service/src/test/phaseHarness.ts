/**
 * A meta on disk run through the sequence runner with the real executor
 * and a fake gateway: the harness of the phase tests "against a fake
 * gateway" (Decision 266(c)). Test-only; callers mock `sleepAsync`.
 *
 * @module test/phaseHarness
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

import { vi } from 'vitest';

import { GatewayExecutor } from '../executor/index.js';
import type { WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import { normalizePath } from '../normalizePath.js';
import { runSequence } from '../orchestrator/index.js';
import type { SequenceResult } from '../orchestrator/sequenceTypes.js';
import type { ProgressEvent } from '../progress/index.js';
import type { QueueOrigin } from '../queue/index.js';
import { SequenceGuard } from '../queue/sequenceGuard.js';
import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';
import type { MetaJson } from '../schema/index.js';
import {
  type FakeGateway,
  type FakeGatewayScript,
  installFakeGateway,
} from './fakeGateway.js';

/** A service config with the schema's defaults. */
export const PHASE_CONFIG: ServiceConfig = serviceConfigSchema.parse({
  watcherUrl: 'http://localhost:3456',
  gatewayUrl: 'http://127.0.0.1:18789',
  metaProperty: { _meta: 'current' },
});

const silentLogger: MinimalLogger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** The phases the gateway was asked to spawn, by task header. */
export const spawnedPhases = (gateway: FakeGateway) =>
  gateway.calls
    .filter((c) => c.tool === 'sessions_spawn')
    .map((c) => /jeeves-meta · (\w+)/.exec(c.args.task as string)?.[1]);

/** What one run takes besides the gateway script. */
export interface HarnessRunOptions {
  /** The service config. Default {@link PHASE_CONFIG}. */
  config?: ServiceConfig;
  /** A logger for the sequence. */
  logger?: MinimalLogger;
  /** The queue entry's origin. Default `scheduled`. */
  origin?: QueueOrigin;
  /** A progress callback. */
  onProgress?: (event: ProgressEvent) => void;
}

/** One meta with a scope file, run against a fake gateway. */
export interface PhaseHarness {
  /** The meta's owner directory. */
  owner: string;
  /** Read the stored `meta.json`. */
  stored: () => MetaJson;
  /** Replace the stored `meta.json`. */
  write: (meta: MetaJson) => void;
  /** Run the meta's sequence against a gateway running `script`. */
  run: (
    script: FakeGatewayScript,
    options?: HarnessRunOptions,
  ) => Promise<{ gateway: FakeGateway; result: SequenceResult }>;
  /** Remove the directory and the fetch stub. */
  cleanup: () => void;
}

/**
 * Create a meta (empty `meta.json`, one scope file) in a temp directory.
 *
 * @returns The harness.
 */
export function makePhaseHarness(): PhaseHarness {
  const dir = normalizePath(mkdtempSync(join(tmpdir(), 'phase-')));
  const owner = `${dir}/owner`;
  const metaJson = `${owner}/.meta/meta.json`;
  mkdirSync(`${owner}/.meta`, { recursive: true });
  writeFileSync(`${owner}/note.md`, 'source');
  writeFileSync(metaJson, '{}');
  const watcher: WatcherClient = {
    walk: vi.fn().mockResolvedValue([`${owner}/note.md`]),
    registerRules: vi.fn(),
  };
  const executor = new GatewayExecutor({
    pollIntervalMs: 1,
    stagingRetries: 0,
    workspaceDir: `${dir}/staging`,
  });

  return {
    owner,
    stored: () => JSON.parse(readFileSync(metaJson, 'utf8')) as MetaJson,
    write: (meta) => {
      writeFileSync(metaJson, JSON.stringify(meta));
    },
    run: async (script, options = {}) => {
      const gateway = installFakeGateway(script);
      const result = await runSequence(
        { path: `${owner}/.meta`, origin: options.origin ?? 'scheduled' },
        {
          config: options.config ?? PHASE_CONFIG,
          executor,
          watcher,
          guard: new SequenceGuard(),
          logger: options.logger ?? silentLogger,
          onProgress: options.onProgress,
        },
      );
      return { gateway, result };
    },
    cleanup: () => {
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
