import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  acquireLock,
  cleanupStaleLocks,
  isHeldInProcess,
  isLocked,
  releaseLock,
} from './lock.js';

const testRoot = join(tmpdir(), `jeeves-meta-lock-${Date.now().toString()}`);
const metaPath = join(testRoot, '.meta');

beforeEach(() => {
  mkdirSync(metaPath, { recursive: true });
});

afterEach(() => {
  releaseLock(metaPath);
  rmSync(testRoot, { recursive: true, force: true });
});

describe('acquireLock', () => {
  it('acquires lock on unlocked directory', () => {
    expect(acquireLock(metaPath)).toBe(true);
    expect(existsSync(join(metaPath, '.lock'))).toBe(true);
  });

  it('fails to acquire when already locked', () => {
    expect(acquireLock(metaPath)).toBe(true);
    expect(acquireLock(metaPath)).toBe(false);
  });

  it('overrides stale lock (> 30 min)', () => {
    const staleDate = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({ _lockPid: 99999, _lockStartedAt: staleDate }),
    );
    expect(acquireLock(metaPath)).toBe(true);
  });

  it('overrides corrupt lock file', () => {
    writeFileSync(join(metaPath, '.lock'), 'not json');
    expect(acquireLock(metaPath)).toBe(true);
  });

  it('overrides staged synthesis result (_id present)', () => {
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({ _id: 'abc', _generatedAt: new Date().toISOString() }),
    );
    expect(acquireLock(metaPath)).toBe(true);
  });
});

describe('releaseLock', () => {
  it('removes lock file', () => {
    acquireLock(metaPath);
    releaseLock(metaPath);
    expect(existsSync(join(metaPath, '.lock'))).toBe(false);
  });

  it('does not throw when no lock exists', () => {
    expect(() => {
      releaseLock(metaPath);
    }).not.toThrow();
  });
});

describe('isLocked', () => {
  it('returns false when no lock exists', () => {
    expect(isLocked(metaPath)).toBe(false);
  });

  it('returns true when lock is fresh', () => {
    acquireLock(metaPath);
    expect(isLocked(metaPath)).toBe(true);
  });

  it('returns false when lock is stale', () => {
    const staleDate = new Date(Date.now() - 31 * 60 * 1000).toISOString();
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({ _lockPid: 99999, _lockStartedAt: staleDate }),
    );
    expect(isLocked(metaPath)).toBe(false);
  });

  it('returns false when lock is corrupt', () => {
    writeFileSync(join(metaPath, '.lock'), 'garbage');
    expect(isLocked(metaPath)).toBe(false);
  });

  it('returns false when lock is staged result', () => {
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({ _id: 'abc', _generatedAt: new Date().toISOString() }),
    );
    expect(isLocked(metaPath)).toBe(false);
  });
});

describe('cleanupStaleLocks', () => {
  it('removes PID-only lock files', () => {
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({
        _lockPid: 99999,
        _lockStartedAt: new Date().toISOString(),
      }),
    );
    const logger = { warn: vi.fn() };
    cleanupStaleLocks([metaPath], logger);
    expect(existsSync(join(metaPath, '.lock'))).toBe(false);
    expect(logger.warn).toHaveBeenCalled();
  });

  it('removes staged synthesis lock files with warning', () => {
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({ _id: 'abc', _generatedAt: new Date().toISOString() }),
    );
    const logger = { warn: vi.fn() };
    cleanupStaleLocks([metaPath], logger);
    expect(existsSync(join(metaPath, '.lock'))).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ metaPath }),
      expect.stringContaining('staged synthesis result'),
    );
  });

  it('no-ops when no lock exists', () => {
    const logger = { warn: vi.fn() };
    cleanupStaleLocks([metaPath], logger);
    expect(logger.warn).not.toHaveBeenCalled();
  });
});

describe('isHeldInProcess (Decision 300)', () => {
  it('is true from acquire to release, whatever the file shows meanwhile', () => {
    const own = join(testRoot, 'held', '.meta');
    mkdirSync(own, { recursive: true });
    expect(isHeldInProcess(own)).toBe(false);
    expect(acquireLock(own)).toBe(true);
    // The holder stages its result: the file is no longer an active lock.
    writeFileSync(join(own, '.lock'), JSON.stringify({ _id: 'staged' }));
    expect(isLocked(own)).toBe(false);
    expect(isHeldInProcess(own.replaceAll('/', '\\'))).toBe(true);
    // Nobody else here takes it over the staged result (Decision 300).
    expect(acquireLock(own)).toBe(false);
    releaseLock(own);
    expect(isHeldInProcess(own)).toBe(false);
  });

  it('is false after a refused acquire', () => {
    const other = join(testRoot, 'other', '.meta');
    mkdirSync(other, { recursive: true });
    writeFileSync(
      join(other, '.lock'),
      JSON.stringify({ _lockPid: 1, _lockStartedAt: new Date().toISOString() }),
    );
    expect(acquireLock(other)).toBe(false);
    expect(isHeldInProcess(other)).toBe(false);
  });
});

describe('cleanupStaleLocks and in-process holders', () => {
  it('leaves a lock a holder here took after start-up, and only that', () => {
    const own = join(testRoot, 'busy', '.meta');
    mkdirSync(own, { recursive: true });
    expect(acquireLock(own)).toBe(true);
    // A leftover beside it is still removed, even an active one with this
    // process's id (an earlier process after a restart).
    writeFileSync(
      join(metaPath, '.lock'),
      JSON.stringify({
        _lockPid: process.pid,
        _lockStartedAt: new Date().toISOString(),
      }),
    );
    try {
      cleanupStaleLocks([own, metaPath]);
      expect(existsSync(join(own, '.lock'))).toBe(true);
      expect(existsSync(join(metaPath, '.lock'))).toBe(false);
    } finally {
      releaseLock(own);
    }
  });
});
