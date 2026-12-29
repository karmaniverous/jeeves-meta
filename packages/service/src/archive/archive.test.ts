/**
 * Test for the clean-up of old snapshots: the newest ones stay.
 *
 * @module archive/archive.test
 */

import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pruneArchive } from './prune.js';

const testRoot = join(tmpdir(), `jeeves-meta-archive-${Date.now().toString()}`);

beforeEach(() => {
  mkdirSync(join(testRoot, '.meta', 'archive'), { recursive: true });
});

afterEach(() => {
  rmSync(testRoot, { recursive: true, force: true });
});

const metaPath = join(testRoot, '.meta');

describe('pruneArchive', () => {
  it(
    'removes oldest files when over maxArchive',
    {
      meta: {
        harm: 'data-loss',
        catches: 'The clean-up of old snapshots deletes the newest ones.',
      },
    },
    async () => {
      const archiveDir = join(metaPath, 'archive');
      for (let i = 0; i < 5; i++) {
        writeFileSync(
          join(archiveDir, `2026-03-0${(i + 1).toString()}T00-00-00Z.json`),
          '{}',
        );
      }

      await pruneArchive(metaPath, 3);
      expect(readdirSync(archiveDir).sort()).toEqual([
        '2026-03-03T00-00-00Z.json',
        '2026-03-04T00-00-00Z.json',
        '2026-03-05T00-00-00Z.json',
      ]);
    },
  );
});
