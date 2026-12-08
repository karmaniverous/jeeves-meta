/**
 * Tests for the runner's last step, writing missing baselines (0.21.0 Dev
 * Plan task 39; Decisions 260, 269, 275(b), 281): a child newer than a
 * pre-0.21 meta is recorded as changed, and a failure is logged, since
 * the sequence's phases are already saved.
 *
 * @module orchestrator/runSequence.baselines.test
 */

import { mkdirSync, writeFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SpawnAbortedError } from '../executor/SpawnAbortedError.js';
import { hashText } from '../inputs/hash.js';
import type * as Read from '../readMetaJson.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

/** Once set, reading meta.json fails. */
const reads = vi.hoisted(() => ({ fail: false }));

vi.mock('../readMetaJson.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Read>();
  return {
    readMetaJson: (metaPath: string) =>
      reads.fail
        ? Promise.reject(new Error('unreadable'))
        : actual.readMetaJson(metaPath),
  };
});

let f: SequenceFixture;

beforeEach(() => {
  f = makeSequenceFixture();
  reads.fail = false;
});

afterEach(() => {
  f.cleanup();
});

describe('writing missing baselines', () => {
  it('logs a failure at warn and keeps the sequence’s result', async () => {
    // Built before 0.21: it lacks baselines.
    f.write({
      _builder: 'brief',
      _content: 'content',
      _generatedAt: '2026-01-01T00:00:00.000Z',
      _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
    });
    f.spawn.mockImplementationOnce(() => {
      reads.fail = true;
      return Promise.resolve({ output: 'not json' });
    });
    const result = await f.run();
    expect(result).toMatchObject({ outcome: 'ran' });
    expect(result.error?.step).toBe('builder');
    expect(f.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Could not write missing baselines after a sequence',
    );
    reads.fail = false;
    expect(f.stored()._phaseState?.builder).toBe('failed');
    expect(f.stored()._inputs).toBeUndefined();
  });

  it('records a child newer than a pre-0.21 meta as changed (281)', async () => {
    const kid = `${f.owner}/kid/.meta`;
    mkdirSync(kid, { recursive: true });
    writeFileSync(
      `${kid}/meta.json`,
      JSON.stringify({
        _content: 'kid content',
        _generatedAt: '2026-06-01T00:00:00.000Z',
      }),
    );
    f.watcher.walk = vi.fn((globs: string[]) =>
      Promise.resolve(
        globs[0].endsWith('/.meta/meta.json') ? [`${kid}/meta.json`] : f.scope,
      ),
    );
    f.write({
      _builder: 'brief',
      _content: 'content',
      _generatedAt: '2026-01-01T00:00:00.000Z',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    f.answer('feedback');
    await f.run();
    const builder = f.stored()._inputs?.builder;
    // Newer than the meta: recorded as changed (the empty hash), so the
    // meta rebuilds once; the architect's record sees its content.
    expect(builder?.childContent).toEqual({ [`${f.owner}/kid`]: '' });
    expect(f.stored()._inputs?.architect?.childContent).toEqual({
      [`${f.owner}/kid`]: hashText('kid content'),
    });
  });

  it('writes them after an abort too (Decision 275(b))', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _generatedAt: '2026-01-01T00:00:00.000Z',
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    const controller = new AbortController();
    f.spawn.mockImplementationOnce(() => {
      controller.abort();
      return Promise.reject(new SpawnAbortedError());
    });
    await f.run('scheduled', { signal: controller.signal });
    expect(f.stored()._error?.code).toBe('ABORT');
    expect(f.stored()._inputs?.architect?.attemptedAt).toBe(
      '2026-01-01T00:00:00.000Z',
    );
  });
});
