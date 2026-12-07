/**
 * A meta on disk run through `orchestratePhase` with the real executor and
 * a fake gateway: the harness of the phase tests "against a fake gateway"
 * (Decision 266(c)). Test-only; callers mock `sleepAsync`.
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
import { orchestratePhase } from '../orchestrator/orchestratePhase.js';
import type { PhaseConfig } from '../orchestrator/phaseCommon.js';
import type { ProgressEvent } from '../progress/index.js';
import type { MetaJson } from '../schema/index.js';
import {
  type FakeGateway,
  type FakeGatewayScript,
  installFakeGateway,
} from './fakeGateway.js';

/** A phase config with core defaults. */
export const PHASE_CONFIG: PhaseConfig = {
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

/** The phases the gateway was asked to spawn, by task header. */
export const spawnedPhases = (gateway: FakeGateway) =>
  gateway.calls
    .filter((c) => c.tool === 'sessions_spawn')
    .map((c) => /jeeves-meta · (\w+)/.exec(c.args.task as string)?.[1]);

/** What one run takes besides the gateway script. */
export interface HarnessRunOptions {
  /** The phase config. Default {@link PHASE_CONFIG}. */
  config?: PhaseConfig;
  /** A logger for the orchestration. */
  logger?: MinimalLogger;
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
  /** Orchestrate the meta once against a gateway running `script`. */
  run: (
    script: FakeGatewayScript,
    options?: HarnessRunOptions,
  ) => Promise<{
    gateway: FakeGateway;
    result: Awaited<ReturnType<typeof orchestratePhase>>;
  }>;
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
      const result = await orchestratePhase(
        options.config ?? PHASE_CONFIG,
        executor,
        watcher,
        `${owner}/.meta`,
        options.onProgress,
        options.logger,
      );
      return { gateway, result };
    },
    cleanup: () => {
      vi.unstubAllGlobals();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
