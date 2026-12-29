/**
 * Test for the meta list: one broken file doesn't stop it.
 *
 * @module discovery/listMetas.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { makeTestConfig } from '../test/testConfig.js';
import { listMetas } from './listMetas.js';

/** Create a mock watcher that returns the given meta paths (simulating watcher walk results). */
function mockWatcher(metaPaths: string[]): WatcherClient {
  return {
    walk: (): Promise<string[]> =>
      Promise.resolve(metaPaths.map((mp) => mp + '/meta.json')),
    registerRules: () => Promise.resolve(),
  };
}

let testDir: string;

beforeEach(() => {
  testDir = join(tmpdir(), 'listMetas-test-' + Date.now().toString());
  mkdirSync(testDir, { recursive: true });
});

afterEach(() => {
  rmSync(testDir, { recursive: true, force: true });
});

/** Helper to create a .meta/meta.json on disk. */
function createMeta(
  metaPath: string,
  meta: Record<string, unknown> = {},
): void {
  mkdirSync(metaPath, { recursive: true });
  writeFileSync(
    join(metaPath, 'meta.json'),
    JSON.stringify({ _id: 'test-id', ...meta }, null, 2),
  );
}

describe('listMetas', () => {
  it(
    'skips unreadable meta.json files',
    {
      meta: {
        harm: 'outage',
        catches:
          'One broken meta.json stops the listing, and with it every scheduled rebuild.',
      },
    },
    async () => {
      const meta1 = join(testDir, 'good', '.meta');
      const meta2 = join(testDir, 'bad', '.meta');

      createMeta(meta1, {});
      // Create directory but with invalid JSON
      mkdirSync(meta2, { recursive: true });
      writeFileSync(join(meta2, 'meta.json'), 'not json');

      const watcher = mockWatcher([meta1, meta2]);
      const result = await listMetas(makeTestConfig(), watcher);

      // Only the good meta should be included
      expect(result.entries).toHaveLength(1);
      expect(result.summary.total).toBe(1);
    },
  );
});
