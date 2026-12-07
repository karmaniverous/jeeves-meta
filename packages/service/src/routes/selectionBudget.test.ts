/**
 * Tests for the path-less `/preview` and `POST /synthesize` around the
 * selection function (Decisions 259, 275(a)): both pass a time bound,
 * counted from the request's start, after which Tier 2 stops and the
 * Tier 1 answer stands; and a trigger whose Tier 2 pass wrote refreshes
 * the meta list the other surfaces read.
 *
 * @module routes/selectionBudget.test
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { normalizePath } from '../normalizePath.js';
import {
  createTestApp,
  createTestMeta,
  makeTestDeps,
  makeTestWatcher,
} from './__testUtils.js';

const OLD = '2026-01-01T00:00:00.000Z';
const NEWER = '2026-06-01T00:00:00.000Z';

let root: string;
let app: FastifyInstance;
let hit: string;
let owed: string;

beforeEach(async () => {
  root = normalizePath(mkdtempSync(join(tmpdir(), 'budget-')));
  hit = join(root, 'hit');
  owed = join(root, 'owed');
  const paths = [
    // Fully fresh, stalest, structure changed: Tier 2's hit, which wins.
    createTestMeta(hit, {
      _content: 'c',
      _builder: 'b',
      _generatedAt: OLD,
      _structureHash: 'old structure',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'fresh' },
    }),
    // Owes the architect already: the Tier 1 answer without the hit.
    createTestMeta(owed, { _generatedAt: NEWER }),
  ];
  app = createTestApp(makeTestDeps({ watcher: makeTestWatcher(paths) }));
  await app.ready();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await app.close();
  rmSync(root, { recursive: true, force: true });
});

/** The answer's meta path, as an owner. */
async function pick(method: 'GET' | 'POST', url: string): Promise<string> {
  const res = await app.inject({
    method,
    url,
    payload: method === 'POST' ? {} : undefined,
  });
  return res.json<{ path: string }>().path.replace(/\/\.meta$/, '');
}

/**
 * Every clock reading is 15 s after the last: less than the 20 s budget
 * between two readings, more once the meta list has been read.
 */
function slowClock(): void {
  let clock = Date.now();
  vi.spyOn(Date, 'now').mockImplementation(() => (clock += 15_000));
}

describe.each([
  ['GET', '/preview'],
  ['POST', '/synthesize'],
] as const)('%s %s without a path', (method, url) => {
  it('runs Tier 2 within the time bound', async () => {
    expect(await pick(method, url)).toBe(normalizePath(hit));
  });

  it('counts the bound from the request start, then takes Tier 1', async () => {
    slowClock();
    expect(await pick(method, url)).toBe(normalizePath(owed));
  });
});

describe('POST /synthesize without a path', () => {
  it('refreshes the meta list after Tier 2 wrote', async () => {
    const before = await app.inject({ method: 'GET', url: '/queue' });
    const owners = (body: { automatic: Array<{ path: string }> }) =>
      body.automatic.map((a) => a.path.replace(/\/\.meta$/, ''));
    expect(owners(before.json())).toEqual([normalizePath(owed)]);
    await pick('POST', '/synthesize');
    const after = await app.inject({ method: 'GET', url: '/queue' });
    expect(owners(after.json())).toContain(normalizePath(hit));
  });
});
