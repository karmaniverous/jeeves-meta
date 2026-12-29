/**
 * Tests for the auto-seed pass: it creates the missing metas, and leaves the
 * existing ones alone.
 *
 * @module seed/autoSeed.test
 */

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import type { MinimalLogger } from '../logger/index.js';
import type { AutoSeedRule } from '../schema/config.js';
import { autoSeedPass } from './autoSeed.js';
import { createMeta } from './createMeta.js';

let testRoot: string;

function createMockWatcher(
  walkResults: Record<string, string[]>,
): WatcherClient {
  return {
    walk: vi.fn().mockImplementation(async (globs: string[]) => {
      return Promise.resolve(walkResults[globs[0]] ?? []);
    }),
    registerRules: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockLogger(): MinimalLogger {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

beforeEach(() => {
  testRoot = join(
    tmpdir(),
    `jeeves-autoseed-${Date.now().toString()}-${Math.random().toString(36).slice(2)}`,
  );
  mkdirSync(testRoot, { recursive: true });
});

afterEach(() => {
  rmSync(testRoot, { recursive: true, force: true });
});

describe('autoSeedPass', () => {
  it(
    'seeds matching directories that lack .meta/',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A seed rule creates no metas, or creates them in the wrong folder or without its settings, and nothing says so.',
      },
    },
    async () => {
      const dirA = join(testRoot, 'a');
      const dirB = join(testRoot, 'b');
      mkdirSync(dirA, { recursive: true });
      mkdirSync(dirB, { recursive: true });

      // Watcher returns forward-slash normalized paths
      const rootFwd = testRoot.replace(/\\/g, '/');
      const watcher = createMockWatcher({
        [`${testRoot}/*/**`]: [
          `${rootFwd}/a/docs/file1.md`,
          `${rootFwd}/b/docs/file2.md`,
        ],
      });

      const rules: AutoSeedRule[] = [
        {
          match: `${testRoot}/*/**`,
          parentDepth: 1,
          steer: 's',
          crossRefs: ['/x'],
        },
      ];
      const logger = createMockLogger();
      const result = await autoSeedPass(rules, watcher, logger);

      expect(result.seeded).toBe(2);
      for (const dir of [dirA, dirB])
        expect(
          JSON.parse(readFileSync(join(dir, '.meta', 'meta.json'), 'utf8')),
        ).toMatchObject({ _steer: 's', _crossRefs: ['/x'] });
    },
  );

  it(
    'skips directories that already have .meta/',
    {
      meta: {
        harm: 'data-loss',
        catches: 'A seed rule replaces existing metas with empty ones.',
      },
    },
    async () => {
      const dirA = join(testRoot, 'a');
      const dirB = join(testRoot, 'b');
      mkdirSync(dirA, { recursive: true });
      mkdirSync(dirB, { recursive: true });

      // Pre-seed dirA
      await createMeta(dirA);

      const rootFwd = testRoot.replace(/\\/g, '/');
      const watcher = createMockWatcher({
        [`${testRoot}/*/**`]: [
          `${rootFwd}/a/file1.md`,
          `${rootFwd}/b/file2.md`,
        ],
      });

      const rules: AutoSeedRule[] = [{ match: `${testRoot}/*/**` }];
      const result = await autoSeedPass(rules, watcher);

      expect(result.seeded).toBe(1);
      // Paths from watcher are forward-slash normalized
      expect(result.paths).toEqual([`${rootFwd}/b`]);
    },
  );
});
