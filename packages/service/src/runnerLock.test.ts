/**
 * Tests for the runner's lock (Decision 275(d)): an in-process holder's is
 * waited for, up to a bound, and never written over.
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
import { acquireRunnerLock } from './runnerLock.js';

let dir: string;
let metaPath: string;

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
  it(
    'gives up when an in-process holder outlasts the bound, leaving its lock',
    {
      meta: {
        harm: 'outage',
        catches:
          'The queue waits without limit for a lock that is never released, so nothing else is rebuilt.',
      },
    },
    async () => {
      expect(acquireLock(metaPath)).toBe(true);
      const before = readFileSync(join(metaPath, '.lock'), 'utf8');
      // A clock that jumps past the bound after the first check.
      let t = 0;
      const now = () => (t += 1_000);
      expect(
        await acquireRunnerLock(metaPath, { waitMs: 1_500, pollMs: 1, now }),
      ).toBe('timedOut');
      expect(readFileSync(join(metaPath, '.lock'), 'utf8')).toBe(before);
    },
  );

  it(
    'waits while a holder here has staged its result, not writing over it',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A rebuild writes over a result that another part of the service is still saving.',
      },
    },
    async () => {
      // A holder in this process: its lock, then its staged result (no
      // longer "active" on disk), released 150 ms later.
      expect(acquireLock(metaPath)).toBe(true);
      writeFileSync(join(metaPath, '.lock'), JSON.stringify({ _id: 'staged' }));
      setTimeout(() => {
        releaseLock(metaPath);
      }, 150);
      const started = Date.now();
      expect(await acquireRunnerLock(metaPath, { waitMs: 60_000 })).toBe(
        'taken',
      );
      expect(Date.now() - started).toBeGreaterThanOrEqual(100);
    },
  );
});
