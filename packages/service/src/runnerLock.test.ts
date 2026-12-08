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

import { acquireLock, releaseLock } from './lock.js';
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
  releaseLock(metaPath);
  rmSync(dir, { recursive: true, force: true });
});

describe('acquireRunnerLock', () => {
  it('takes a free lock at once', async () => {
    expect(await acquireRunnerLock(metaPath)).toBe('taken');
    expect(lockPid()).toBe(process.pid);
  });

  it('refuses another process’s lock at once, without waiting', async () => {
    lockBy(process.pid + 1);
    expect(isLockedByOtherProcess(metaPath)).toBe(true);
    const started = Date.now();
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe(
      'otherProcess',
    );
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(lockPid()).toBe(process.pid + 1);
  });

  it('counts an active lock of this process’s id but no holder here as another process’s (a restart)', async () => {
    lockBy(process.pid);
    expect(isLockedByOtherProcess(metaPath)).toBe(true);
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe(
      'otherProcess',
    );
  });

  it('waits for an in-process holder, then takes the lock', async () => {
    expect(acquireLock(metaPath)).toBe(true);
    expect(isLockedByOtherProcess(metaPath)).toBe(false);
    setTimeout(() => {
      releaseLock(metaPath);
    }, 150);
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe('taken');
  });

  it('gives up when an in-process holder outlasts the bound, leaving its lock', async () => {
    expect(acquireLock(metaPath)).toBe(true);
    const before = readFileSync(join(metaPath, '.lock'), 'utf8');
    // A clock that jumps past the bound after the first check.
    let t = 0;
    const now = () => (t += 1_000);
    expect(
      await acquireRunnerLock(metaPath, { waitMs: 1_500, pollMs: 1, now }),
    ).toBe('timedOut');
    expect(readFileSync(join(metaPath, '.lock'), 'utf8')).toBe(before);
  });

  it('waits while a holder here has staged its result, not writing over it', async () => {
    // A holder in this process: its lock, then its staged result (no
    // longer "active" on disk), released 150 ms later.
    expect(acquireLock(metaPath)).toBe(true);
    writeFileSync(join(metaPath, '.lock'), JSON.stringify({ _id: 'staged' }));
    setTimeout(() => {
      releaseLock(metaPath);
    }, 150);
    const started = Date.now();
    expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe('taken');
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
  });

  it('times out on a holder here past the bound, writing nothing', async () => {
    expect(acquireLock(metaPath)).toBe(true);
    writeFileSync(join(metaPath, '.lock'), '');
    let t = 0;
    const now = () => (t += 1_000);
    try {
      expect(
        await acquireRunnerLock(metaPath, { waitMs: 1_500, pollMs: 1, now }),
      ).toBe('timedOut');
      expect(readFileSync(join(metaPath, '.lock'), 'utf8')).toBe('');
    } finally {
      releaseLock(metaPath);
    }
  });

  it('takes a staged or corrupt lock no holder here has (left over)', async () => {
    for (const leftover of [JSON.stringify({ _id: 'staged' }), '{ nope']) {
      writeFileSync(join(metaPath, '.lock'), leftover);
      expect(await acquireRunnerLock(metaPath, { waitMs: 5_000 })).toBe(
        'taken',
      );
      expect(lockPid()).toBe(process.pid);
      releaseLock(metaPath);
    }
  });

  it('ends the wait on an abort, leaving the holder’s lock', async () => {
    expect(acquireLock(metaPath)).toBe(true);
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
    }, 50);
    expect(
      await acquireRunnerLock(metaPath, {
        waitMs: 60_000,
        signal: controller.signal,
      }),
    ).toBe('aborted');
    expect(lockPid()).toBe(process.pid);
  });

  it('waits 10 s by default for an in-process holder', async () => {
    expect(acquireLock(metaPath)).toBe(true);
    // Each reading of the clock moves it on 4 s: 10 s is out at the third.
    let t = 0;
    let reads = 0;
    const now = () => {
      reads++;
      return (t += 4_000);
    };
    expect(await acquireRunnerLock(metaPath, { pollMs: 1, now })).toBe(
      'timedOut',
    );
    expect(reads).toBe(4);
  });
});
