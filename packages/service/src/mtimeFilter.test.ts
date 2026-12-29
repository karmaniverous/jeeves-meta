/**
 * Test for the check of modification times: a file that is gone is skipped.
 *
 * @module mtimeFilter.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hasModifiedAfter } from './mtimeFilter.js';
import { normalizePath } from './normalizePath.js';

const testDir = join(tmpdir(), `mtime-test-${Date.now().toString()}`);
const fileA = normalizePath(join(testDir, 'a.txt'));

beforeAll(() => {
  mkdirSync(testDir, { recursive: true });
  writeFileSync(join(testDir, 'a.txt'), 'a');
  writeFileSync(join(testDir, 'b.txt'), 'b');
});

afterAll(() => {
  rmSync(testDir, { recursive: true, force: true });
});

describe('hasModifiedAfter', () => {
  it(
    'skips unreadable files without throwing',
    {
      meta: {
        harm: 'outage',
        catches:
          'One file deleted during a scan stops change detection for every meta.',
      },
    },
    () => {
      expect(
        hasModifiedAfter(
          ['/nonexistent/path.txt', fileA],
          new Date('2000-01-01').getTime(),
        ),
      ).toBe(true);
    },
  );
});
