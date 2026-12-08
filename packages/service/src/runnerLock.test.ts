/**
 * Tests for the runner's lock (0.21.0 Dev Plan task 39; Decision 275(d),
 * Q74): another process's lock is refused at once; an in-process holder's
 * is waited for, up to a bound, and never written over.
 *
 * @module runnerLock.test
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

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { releaseLock } from './lock.js';
import { acquireRunnerLock, isLockedByOtherProcess } from './runnerLock.js';

let dir: string;
let metaPath: string;

const lockBy = (pid: number) => {
  writeFileSync(
    join(metaPath, '.lock'),
    JSON.stringify({ _lockPid: pid, _lockStartedAt: new Date().toISOString() }),
  );
};
const lockPid = () =>
  (
    JSON.parse(readFileSync(join(metaPath, '.lock'), 'utf8')) as {
      _lockPid: number;
    }
  )._lockPid;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'runner-lock-'));
  metaPath = join(dir, '.meta');
  mkdirSync(metaPath);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('acquireRunnerLock', () => {
  it('takes a free lock at once', async () => {
    expect(await acquireRunnerLock(metaPath)).toBe(true);
    expect(lockPid()).toBe(process.pid);
  });

  it('refuses another process’s lock at once, without waiting', async () => {
    lockBy(process.pid + 1);
    expect(isLockedByOtherProcess(metaPath)).toBe(true);
    const started = Date.now();
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(lockPid()).toBe(process.pid + 1);
  });

  it('waits for an in-process holder, then takes the lock', async () => {
    lockBy(process.pid);
    expect(isLockedByOtherProcess(metaPath)).toBe(false);
    setTimeout(() => {
      releaseLock(metaPath);
    }, 150);
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe(true);
  });

  it('gives up when an in-process holder outlasts the bound, leaving its lock', async () => {
    lockBy(process.pid);
    const before = readFileSync(join(metaPath, '.lock'), 'utf8');
    // A clock that jumps past the bound after the first check.
    let t = 0;
    const now = () => (t += 1_000);
    expect(await acquireRunnerLock(metaPath, { waitMs: 1_500, now })).toBe(
      false,
    );
    expect(readFileSync(join(metaPath, '.lock'), 'utf8')).toBe(before);
  });
});
