/**
 * Pluggable executor interface for LLM subprocess invocation.
 *
 * @module interfaces/MetaExecutor
 */

/** Options for spawning a synthesis subprocess. */
export interface MetaSpawnOptions {
  /** Model override for this subprocess. */
  model?: string;
  /** Label for the spawned session. */
  label?: string;
  /** Thinking level (e.g. "low", "medium", "high"). */
  thinking?: string;
  /**
   * The sequence's abort signal (Decision 243): an abort before or during
   * the spawn ends it with `SpawnAbortedError`.
   */
  signal?: AbortSignal;
}

/** Result of a spawn call, including optional token usage. */
export interface MetaSpawnResult {
  /** Subprocess output text. */
  output: string;
  /** Token count for this call, if available from the executor. */
  tokens?: number;
  /** The session that produced it, when the executor has one. */
  sessionKey?: string;
}

/** Which of the tools a builder must not call a session called (#213). */
export interface SessionToolCalls {
  sessionsSpawn: boolean;
  sessionsYield: boolean;
}

/**
 * Interface for spawning synthesis subprocesses.
 *
 * The executor abstracts the LLM invocation mechanism. The orchestrator
 * calls spawn() sequentially for architect, builder, and critic steps.
 * Each call blocks until the subprocess completes and returns its result.
 */
export interface MetaExecutor {
  /**
   * Spawn a subprocess with the given task prompt.
   *
   * @param task - Full task prompt for the subprocess.
   * @param options - Optional model and timeout overrides.
   * @returns The subprocess result with output and optional token count.
   */
  spawn(task: string, options?: MetaSpawnOptions): Promise<MetaSpawnResult>;

  /**
   * Whether the executor has been aborted by the operator. A phase that
   * fails while it is set records `_error.code` `ABORT`.
   */
  readonly aborted?: boolean;

  /**
   * Whether a session's history calls `sessions_spawn` or `sessions_yield`,
   * for the builder parse-failure diagnostic (Decision 285).
   *
   * @param sessionKey - A session this executor spawned.
   */
  sessionToolCalls?(sessionKey: string): Promise<SessionToolCalls>;
}
