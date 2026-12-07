/**
 * Tests that `listMetas` measures staleness against one clock reading per
 * scan (#264), so metas with the same `_generatedAt` tie exactly even when
 * the clock moves during the scan.
 *
 * @module discovery/listMetas.clock.test
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';
import type { MetaConfig } from '../schema/index.js';
import { listMetas } from './listMetas.js';

const T = '2026-12-01T00:00:00.000Z';
const config = { depthWeight: 0.5 } as MetaConfig;
let root: string;

beforeEach(() => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'list-clock-')));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

/** Write metas with the same `_generatedAt`; a watcher that walks them. */
function corpus(names: string[]): WatcherClient {
  const files = names.map((name) => {
    const metaDir = join(root, name, '.meta');
    mkdirSync(metaDir, { recursive: true });
    writeFileSync(
      join(metaDir, 'meta.json'),
      JSON.stringify({ _generatedAt: T }),
    );
    return normalizePath(join(metaDir, 'meta.json'));
  });
  return {
    walk: () => Promise.resolve(files),
    registerRules: () => Promise.resolve(),
  };
}

describe('listMetas clock', () => {
  it('reads the clock once, so equal times tie while it moves', async () => {
    const watcher = corpus(['a', 'b', 'c']);
    let clock = Date.parse(T) + 10_000;
    // Every reading moves the clock on by a second.
    vi.spyOn(Date, 'now').mockImplementation(() => (clock += 1000));
    const { entries } = await listMetas(config, watcher);
    const staleness = new Set(entries.map((e) => e.stalenessSeconds));
    expect(entries).toHaveLength(3);
    expect(staleness.size).toBe(1);
  });

  it('measures against the clock reading it is given', async () => {
    const watcher = corpus(['a']);
    const { entries } = await listMetas(config, watcher, Date.parse(T) + 5000);
    expect(entries[0].stalenessSeconds).toBe(5);
  });
});
