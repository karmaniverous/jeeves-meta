/**
 * How the sequence runner takes a meta's `.lock` (Decisions 275(d), 300):
 * a lock another process wrote ends the sequence; a lock this service
 * process holds (Tier 2's scan, `POST /synthesize`'s detection), or one
 * being staged, is waited for, up to a bound, and never written over. An
 * abort ends the wait. Reads and writes `.meta/.lock` through `lock.ts`.
 *
 * @module runnerLock
 */

import { statSync } from 'node:fs';
import { join } from 'node:path';

import { acquireLock, readLockState } from './lock.js';

/** How long the runner waits for an in-process holder's lock. */
export const IN_PROCESS_LOCK_WAIT_MS = 10_000;

/** How often it checks while waiting. */
export const LOCK_POLL_MS = 100;

/**
 * How recent a staged lock must be to count as a holder between its two
 * writes; an older one is left over (a crash) and taken at once.
 */
export const STAGED_GRACE_MS = 1_000;

/** Whether a staged lock was written within {@link STAGED_GRACE_MS}. */
function stagedRecently(metaPath: string, nowMs: number): boolean {
  try {
    return nowMs - statSync(join(metaPath, '.lock')).mtimeMs < STAGED_GRACE_MS;
  } catch {
    return false;
  }
}

/**
 * Whether an active lock was written by another process: its `_lockPid`
 * is not this process's.
 *
 * @param metaPath - Absolute path to the .meta directory.
 * @returns True when another process holds the lock.
 */
export function isLockedByOtherProcess(metaPath: string): boolean {
  const state = readLockState(metaPath);
  return state.active && state.data?._lockPid !== process.pid;
}

/**
 * How taking the lock ended: taken; refused for another process's lock;
 * timed out on an in-process holder; or aborted while waiting.
 */
export type RunnerLockResult =
  'taken' | 'otherProcess' | 'timedOut' | 'aborted';

/** Options for {@link acquireRunnerLock}. */
export interface RunnerLockOptions {
  /** The bound on waiting. Default {@link IN_PROCESS_LOCK_WAIT_MS}. */
  waitMs?: number;
  /** The poll interval. Default {@link LOCK_POLL_MS}. */
  pollMs?: number;
  /** The clock (epoch ms); defaults to `Date.now`. */
  now?: () => number;
  /** The sequence's abort signal, which ends the wait. */
  signal?: AbortSignal;
}

/**
 * Take a meta's lock for the runner: at once when free; after waiting for
 * an in-process holder to release it, or for a staged lock written within
 * the last second (a holder between its two writes) to clear; not when
 * another process holds it, the wait for an active holder runs out, or the
 * sequence is aborted. An older staged lock (a crash left it) is taken at
 * once, and so is a recent one still there at the bound.
 *
 * @param metaPath - Absolute path to the .meta directory.
 * @param options - The wait's bound, poll interval, clock and signal.
 * @returns How it ended.
 */
export async function acquireRunnerLock(
  metaPath: string,
  options: RunnerLockOptions = {},
): Promise<RunnerLockResult> {
  const {
    waitMs = IN_PROCESS_LOCK_WAIT_MS,
    pollMs = LOCK_POLL_MS,
    now = Date.now,
    signal,
  } = options;
  const deadline = now() + waitMs;
  for (;;) {
    if (signal?.aborted) return 'aborted';
    const state = readLockState(metaPath);
    const waiting = now() < deadline;
    if (state.active) {
      if (state.data?._lockPid !== process.pid) return 'otherProcess';
      if (!waiting) return 'timedOut';
    } else if (
      !(state.staged && waiting && stagedRecently(metaPath, Date.now())) &&
      acquireLock(metaPath)
    ) {
      return 'taken';
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
