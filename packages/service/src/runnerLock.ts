/**
 * How the sequence runner takes a meta's `.lock` (Decision 275(d) as
 * resolved by Q74): a lock another process wrote ends the sequence; a
 * lock this service process holds (Tier 2's scan, `POST /synthesize`'s
 * detection) is waited for, up to a bound, and never written over.
 * Reads and writes `.meta/.lock` through `lock.ts`.
 *
 * @module runnerLock
 */

import { acquireLock, readLockState } from './lock.js';

/** How long the runner waits for an in-process holder's lock. */
export const IN_PROCESS_LOCK_WAIT_MS = 10_000;

/** How often it checks while waiting. */
const POLL_MS = 100;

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

/** Options for {@link acquireRunnerLock}. */
export interface RunnerLockOptions {
  /** The bound on waiting for an in-process holder. */
  waitMs?: number;
  /** The clock (epoch ms); defaults to `Date.now`. */
  now?: () => number;
}

/**
 * Take a meta's lock for the runner: at once when free, after waiting for
 * an in-process holder to release it, or not at all when another process
 * holds it or the wait runs out.
 *
 * @param metaPath - Absolute path to the .meta directory.
 * @param options - The wait's bound and clock.
 * @returns True when the lock was taken.
 */
export async function acquireRunnerLock(
  metaPath: string,
  options: RunnerLockOptions = {},
): Promise<boolean> {
  const { waitMs = IN_PROCESS_LOCK_WAIT_MS, now = Date.now } = options;
  const deadline = now() + waitMs;
  for (;;) {
    if (acquireLock(metaPath)) return true;
    if (isLockedByOtherProcess(metaPath) || now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
