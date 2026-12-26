/**
 * MetaExecutor implementation using the OpenClaw gateway HTTP API.
 *
 * Spawns a sub-agent session, polls it until it ends, and collects the
 * output file it writes; waits for a yielded session (#213). Gateway I/O
 * through {@link GatewayClient}; staging files on the local filesystem.
 *
 * @module executor/GatewayExecutor
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sleepAsync } from '@karmaniverous/jeeves';

import type {
  MetaExecutor,
  MetaSpawnOptions,
  MetaSpawnResult,
  SessionToolCalls,
} from '../interfaces/index.js';
import { DIAGNOSTIC_HISTORY_LIMIT, GatewayClient } from './gatewayClient.js';
import {
  callsTool,
  historyTimedOut,
  isYielded,
  lastAssistantText,
} from './sessionHistory.js';
import { SpawnAbortedError } from './SpawnAbortedError.js';
import { SpawnNoOutputError } from './SpawnNoOutputError.js';
import { SpawnTimeoutError } from './SpawnTimeoutError.js';
import {
  cleanupOutputFile,
  readStagingFile,
  withOutputDelivery,
} from './stagingFile.js';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const DEFAULT_SAFETY_VALVE_MS = 3_600_000; // 1 hour fallback

/** Options for the GatewayExecutor. */
export interface GatewayExecutorOptions {
  /** OpenClaw gateway base URL. Default: http://127.0.0.1:18789 */
  gatewayUrl?: string;
  /** Bearer token for gateway authentication. */
  apiKey?: string;
  /** Polling interval in ms. Default: 5000. */
  pollIntervalMs?: number;
  /** Workspace directory for output staging. Default: OS temp dir + /jeeves-meta. */
  workspaceDir?: string;
  /** Max retries when staging file not yet visible after session completion. Default: 10. */
  stagingRetries?: number;
  /** Delay between retries in ms. Default: 250. */
  stagingRetryDelayMs?: number;
}

/** One running spawn: its session, output file and safety valve. */
interface Spawned {
  sessionKey: string;
  outputPath: string;
  safetyValveMs: number;
  deadline: number;
}

/**
 * MetaExecutor that spawns OpenClaw sessions via the gateway's
 * `/tools/invoke` endpoint.
 */
export class GatewayExecutor implements MetaExecutor {
  private readonly client: GatewayClient;
  private readonly pollIntervalMs: number;
  private readonly workspaceDir: string;
  private readonly stagingRetries: number;
  private readonly stagingRetryDelayMs: number;
  private controller: AbortController = new AbortController();

  constructor(options: GatewayExecutorOptions = {}) {
    const gatewayUrl = (options.gatewayUrl ?? 'http://127.0.0.1:18789').replace(
      /\/+$/,
      '',
    );
    this.client = new GatewayClient(gatewayUrl, options.apiKey);
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.workspaceDir = options.workspaceDir ?? join(tmpdir(), 'jeeves-meta');
    this.stagingRetries = options.stagingRetries ?? 10;
    this.stagingRetryDelayMs = options.stagingRetryDelayMs ?? 250;
  }

  /** Whether this executor has been aborted by the operator. */
  get aborted(): boolean {
    return this.controller.signal.aborted;
  }

  /** Abort the currently running spawn, if any. */
  abort(): void {
    this.controller.abort();
  }

  /**
   * Whether a session's history calls `sessions_spawn` or `sessions_yield`
   * (Decision 285). Throws when the history cannot be read.
   */
  async sessionToolCalls(sessionKey: string): Promise<SessionToolCalls> {
    const messages = await this.client.history(
      sessionKey,
      DIAGNOSTIC_HISTORY_LIMIT,
    );
    return {
      sessionsSpawn: callsTool(messages, 'sessions_spawn'),
      sessionsYield: callsTool(messages, 'sessions_yield'),
    };
  }

  /** Throw if the operator aborted, removing the output file. */
  private throwIfAborted(outputPath: string): void {
    if (!this.aborted) return;
    cleanupOutputFile(outputPath);
    throw new SpawnAbortedError();
  }

  async spawn(
    task: string,
    options?: MetaSpawnOptions,
  ): Promise<MetaSpawnResult> {
    const controller = new AbortController();
    this.controller = controller;
    // A sequence's abort reaches its running spawn (Decision 243).
    const signal = options?.signal;
    const onAbort = () => {
      controller.abort();
    };
    if (signal?.aborted) controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      if (this.aborted) throw new SpawnAbortedError();
      return await this.run(task, options);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  /** Spawn the session and poll it until it can be collected. */
  private async run(
    task: string,
    options?: MetaSpawnOptions,
  ): Promise<MetaSpawnResult> {
    const spawned = await this.start(task, options);

    // Gateway owns the session's lifecycle. The loop ends on collection,
    // abort, a gateway timeout, no output, or the safety valve.
    await sleepAsync(3000);
    while (true) {
      if (Date.now() >= spawned.deadline) {
        cleanupOutputFile(spawned.outputPath);
        throw new SpawnTimeoutError(
          'Safety-valve deadline exceeded (' +
            spawned.safetyValveMs.toString() +
            'ms) — gateway timeout may be misconfigured',
          spawned.outputPath,
        );
      }
      this.throwIfAborted(spawned.outputPath);

      const result = await this.poll(spawned);
      if (result) return result;
      await sleepAsync(this.pollIntervalMs);
    }
  }

  /** Spawn the session, with a unique output file and label. */
  private async start(
    task: string,
    options?: MetaSpawnOptions,
  ): Promise<Spawned> {
    // Safety valve: the gateway's run timeout + 60 s, else 1 hour. A
    // circuit breaker, not a timeout mechanism.
    const gatewayTimeoutMs = await this.client.runTimeoutMs();
    const safetyValveMs = gatewayTimeoutMs
      ? gatewayTimeoutMs + 60_000
      : DEFAULT_SAFETY_VALVE_MS;
    const deadline = Date.now() + safetyValveMs;

    if (!existsSync(this.workspaceDir))
      mkdirSync(this.workspaceDir, { recursive: true });
    const outputId = randomUUID();
    const outputPath = this.workspaceDir + '/output-' + outputId + '.json';

    // Gateway labels persist after completion, so each spawn gets its own.
    const label =
      (options?.label ?? 'jeeves-meta-synthesis') + '-' + outputId.slice(0, 8);
    const spawnResult = await this.client.invoke('sessions_spawn', {
      task: withOutputDelivery(task, outputPath),
      label,
      // The output file and polling collect the result. By default the
      // gateway would also hand it to the main session, as a full turn.
      expectsCompletionMessage: false,
      ...(options?.thinking ? { thinking: options.thinking } : {}),
      ...(options?.model ? { model: options.model } : {}),
    });

    const details = spawnResult.result?.details ?? spawnResult.result ?? {};
    const sessionKey = details.childSessionKey ?? details.sessionKey;
    if (typeof sessionKey !== 'string' || !sessionKey) {
      throw new Error(
        'Gateway sessions_spawn returned no sessionKey: ' +
          JSON.stringify(spawnResult),
      );
    }
    return { sessionKey, outputPath, safetyValveMs, deadline };
  }

  /**
   * One poll: the result once the session can be collected, or undefined
   * to keep polling. A transient gateway failure keeps polling.
   */
  private async poll(spawned: Spawned): Promise<MetaSpawnResult | undefined> {
    const { sessionKey, outputPath } = spawned;
    try {
      // Completion is gated on sessions_list only: history stop reasons
      // can false-positive on sessions_yield artifacts (#200). History is
      // read after it, so the yield check sees the latest messages.
      const info = await this.client.sessionInfo(sessionKey);
      if (!info.completed) return undefined;
      const messages = await this.client.history(sessionKey);
      // Tokens are read when the output is collected (Decision 262).
      const tokens = info.tokens;

      if (info.timedOut || historyTimedOut(messages)) {
        const output = readStagingFile(outputPath);
        if (output !== undefined) return { output, tokens, sessionKey };
        // No output or partial output: thrown for _state recovery.
        throw new SpawnTimeoutError(
          'Gateway-side timeout detected (session status: timeout)',
          outputPath,
        );
      }

      const output = readStagingFile(outputPath);
      if (output !== undefined) return { output, tokens, sessionKey };

      // A yielded session writes its file after it resumes: keep polling
      // for it until the safety valve (#213; Decisions 228, 292). A killed
      // one never resumes.
      if (!info.killed && isYielded(messages)) return undefined;

      return await this.collectLate(spawned, messages, tokens);
    } catch (err) {
      if (
        err instanceof SpawnTimeoutError ||
        err instanceof SpawnAbortedError ||
        err instanceof SpawnNoOutputError
      )
        throw err;
      return undefined;
    }
  }

  /**
   * A session that ended without a visible output file: a short grace for
   * the file, then the last assistant text, else NO_OUTPUT (Decision
   * 282(c)).
   */
  private async collectLate(
    { sessionKey, outputPath }: Spawned,
    messages: Parameters<typeof lastAssistantText>[0],
    tokens: number | undefined,
  ): Promise<MetaSpawnResult> {
    for (let i = 0; i < this.stagingRetries; i++) {
      await sleepAsync(this.stagingRetryDelayMs);
      // The operator may abort during the sleep.
      this.throwIfAborted(outputPath);
      const output = readStagingFile(outputPath);
      if (output !== undefined) return { output, tokens, sessionKey };
    }
    const text = lastAssistantText(messages);
    if (text !== undefined) return { output: text, tokens, sessionKey };
    throw new SpawnNoOutputError();
  }
}
