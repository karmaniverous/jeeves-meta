/**
 * Tests for the `.lock` file: one holder at a time, and a lock left by a
 * crash doesn't last.
 *
 * @module lock.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { acquireLock, releaseLock } from './lock.js';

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
  it(
    'fails to acquire when already locked',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'Two writers hold the same meta at once, and one overwrites what the other saved.',
      },
    },
    () => {
      expect(acquireLock(metaPath)).toBe(true);
      expect(acquireLock(metaPath)).toBe(false);
    },
  );

  it(
    'overrides stale lock (> 30 min)',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A lock left by a crash is respected for good, so its meta is never rebuilt again.',
      },
    },
    () => {
      const staleDate = new Date(Date.now() - 31 * 60 * 1000).toISOString();
      writeFileSync(
        join(metaPath, '.lock'),
        JSON.stringify({ _lockPid: 99999, _lockStartedAt: staleDate }),
      );
      expect(acquireLock(metaPath)).toBe(true);
    },
  );

  it(
    'overrides corrupt lock file',
    {
      meta: {
        harm: 'silent-failure',
        catches: 'A lock file cut short by a crash blocks its meta for good.',
      },
    },
    () => {
      writeFileSync(join(metaPath, '.lock'), 'not json');
      expect(acquireLock(metaPath)).toBe(true);
    },
  );
});
