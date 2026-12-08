/**
 * How the sequence runner takes a meta's `.lock` (Decisions 275(d), 300):
 * a lock another process wrote ends the sequence; a lock a holder in this
 * service process has acquired and not released (Tier 2's scan,
 * `POST /synthesize`'s detection), whatever the file shows meanwhile, is
 * waited for, up to a bound, and never written over. An abort ends the
 * wait. Reads and writes `.meta/.lock` through `lock.ts`.
 *
 * @module runnerLock
 */

import { acquireLock, isHeldInProcess, readLockState } from './lock.js';

/** How long the runner waits for an in-process holder's lock. */
export const IN_PROCESS_LOCK_WAIT_MS = 10_000;

/** How often it checks while waiting. */
export const LOCK_POLL_MS = 100;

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
  /** An abort signal, which ends the wait. */
  signal?: AbortSignal;
}

/**
 * Take a meta's lock for the runner: at once when free (a stale, corrupt
 * or left-over staged lock counts as free, as for `acquireLock`); after
 * waiting while a holder in this process has it, or while an active lock
 * of this process's id is there; never over another process's active
 * lock, past the bound, or once the signal aborts.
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
    if (isLockedByOtherProcess(metaPath)) return 'otherProcess';
    const held = isHeldInProcess(metaPath) || readLockState(metaPath).active;
    if (!held && acquireLock(metaPath)) return 'taken';
    if (held && now() >= deadline) return 'timedOut';
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}
