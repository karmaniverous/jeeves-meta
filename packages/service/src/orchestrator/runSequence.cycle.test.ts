/**
 * Tests for the sequence runner's phase loop (0.21.0 Dev Plan task 39;
 * #257; Decisions 220, 239, 250, 275(b), 276): a meta runs the phases it
 * owes back to back, each once; the sequence stops at a failure, a
 * decline, or `_disabled` on a scheduled pick; the runner completes the
 * cycle and writes the baselines still missing.
 *
 * @module orchestrator/runSequence.cycle.test
 */

import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { hashText } from '../inputs/hash.js';
import type { MetaJson } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

const OLD = '2026-01-01T00:00:00.000Z';
const BUILD = '{"_content":"built"}';

let f: SequenceFixture;

const archived = () =>
  existsSync(`${f.metaPath}/archive`)
    ? readdirSync(`${f.metaPath}/archive`).length
    : 0;

/** A built meta owing its builder. */
const owingBuilder = (overrides: Partial<MetaJson> = {}): MetaJson => ({
  _builder: 'brief',
  _content: 'content',
  _generatedAt: OLD,
  _synthesisCount: 2,
  _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
  ...overrides,
});

beforeEach(() => {
  f = makeSequenceFixture();
});

afterEach(() => {
  f.cleanup();
});

describe('one sequence, one full cycle', () => {
  it('runs architect, builder and critic back to back, archiving once', async () => {
    f.answer('a brief', BUILD, 'feedback');
    const onPhaseStart = vi.fn();
    const result = await f.run('scheduled', { onPhaseStart });

    expect(f.spawned()).toEqual(['ARCHITECT', 'BUILDER', 'CRITIC']);
    expect(onPhaseStart.mock.calls).toEqual([
      ['architect'],
      ['builder'],
      ['critic'],
    ]);
    expect(result).toMatchObject({ outcome: 'ran', cycleComplete: true });
    const meta = f.stored();
    expect(meta._content).toBe('built');
    expect(meta._feedback).toBe('feedback');
    expect(meta._synthesisCount).toBe(1);
    expect(archived()).toBe(1);
  });

  it('runs only builder and critic when the architect is fresh', async () => {
    f.write(owingBuilder());
    f.answer(BUILD, 'feedback');
    await f.run();
    expect(f.spawned()).toEqual(['BUILDER', 'CRITIC']);
    expect(f.stored()._synthesisCount).toBe(3);
    expect(archived()).toBe(1);
  });

  it('runs each phase once: a re-invalidation waits for a later tick', async () => {
    // architectEvery 3: completing this cycle makes the architect owed.
    f.write(owingBuilder());
    f.answer(BUILD, 'feedback');
    await f.run('scheduled', { config: { ...f.config, architectEvery: 3 } });
    expect(f.spawned()).toEqual(['BUILDER', 'CRITIC']);
    expect(f.stored()._synthesisCount).toBe(3);
  });

  it('never runs a phase twice, even if it is owed again (220)', async () => {
    f.write(owingBuilder());
    f.answer(BUILD, BUILD);
    await f.run('scheduled', {
      onProgress: (evt) => {
        // Something marks the builder owed again once it has run.
        if (evt.type === 'phase_complete' && evt.phase === 'builder')
          f.write({
            ...f.stored(),
            _phaseState: {
              architect: 'fresh',
              builder: 'pending',
              critic: 'stale',
            },
          });
      },
    });
    expect(f.spawned()).toEqual(['BUILDER']);
  });

  it('stops at a failure, leaving later phases unchanged', async () => {
    f.write(owingBuilder());
    f.answer('not json');
    const result = await f.run();
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(result.error?.step).toBe('builder');
    expect(result.cycleComplete).toBe(false);
    expect(f.stored()._phaseState).toEqual({
      architect: 'fresh',
      builder: 'failed',
      critic: 'stale',
    });
    expect(f.stored()._synthesisCount).toBe(2);
    expect(archived()).toBe(0);
  });

  it('stops at a decline, counting the cycle without archiving (239)', async () => {
    f.write(
      owingBuilder({
        _inputs: {
          builder: {
            startedAt: OLD,
            brief: hashText('brief'),
            childContent: {},
            crossRefContent: {},
          },
        },
      }),
    );
    f.answer('ANNOUNCE_SKIP');
    const result = await f.run();
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(result.declined).toEqual({ reason: 'ANNOUNCE_SKIP' });
    expect(result.cycleComplete).toBe(true);
    expect(f.stored()._synthesisCount).toBe(3);
    expect(f.stored()._content).toBe('content');
    expect(archived()).toBe(0);
  });
});

describe('changes during a sequence (Decision 250)', () => {
  it('stops a scheduled sequence when _disabled is set before the next phase', async () => {
    f.write(owingBuilder());
    f.spawn.mockImplementationOnce(() => {
      // A PATCH lands while the builder runs.
      f.write({ ...f.stored(), _disabled: true });
      return Promise.resolve({ output: BUILD });
    });
    await f.run('scheduled');
    expect(f.spawned()).toEqual(['BUILDER']);
    expect(f.stored()._disabled).toBe(true);
    expect(f.stored()._content).toBe('built');
  });

  it('keeps a manual sequence going when _disabled is set', async () => {
    f.write(owingBuilder());
    f.spawn.mockImplementationOnce(() => {
      f.write({ ...f.stored(), _disabled: true });
      return Promise.resolve({ output: BUILD });
    });
    f.answer('feedback');
    await f.run('manual');
    expect(f.spawned()).toEqual(['BUILDER', 'CRITIC']);
  });

  it('runs the next phase with a steer patched meanwhile', async () => {
    f.write(owingBuilder());
    f.spawn.mockImplementationOnce(() => {
      f.write({ ...f.stored(), _steer: 'patched steer' });
      return Promise.resolve({ output: BUILD });
    });
    f.answer('feedback');
    await f.run();
    expect(f.spawn.mock.calls[1][0]).toContain('patched steer');
    expect(f.stored()._steer).toBe('patched steer');
  });
});

describe('records and baselines', () => {
  it('gives the builder the children built since the previous build, though the architect ran first (276)', async () => {
    const child = (name: string, at: string) => {
      const dir = `${f.owner}/${name}/.meta`;
      return { dir, at, content: `${name} content` };
    };
    const kids = [
      child('older', '2025-12-01T00:00:00.000Z'),
      child('newer', '2026-02-01T00:00:00.000Z'),
    ];
    for (const k of kids) {
      mkdirSync(k.dir, { recursive: true });
      writeFileSync(
        `${k.dir}/meta.json`,
        JSON.stringify({ _content: k.content, _generatedAt: k.at }),
      );
    }
    f.watcher.walk = vi.fn((globs: string[]) =>
      Promise.resolve(
        globs[0].endsWith('/.meta/meta.json')
          ? kids.map((k) => `${k.dir}/meta.json`)
          : f.scope,
      ),
    );
    // Built before 0.21, owing the architect: no builder record.
    f.write(
      owingBuilder({
        _phaseState: {
          architect: 'pending',
          builder: 'stale',
          critic: 'stale',
        },
      }),
    );
    f.answer('a new brief', BUILD, 'feedback');
    await f.run();

    const builderTask = f.spawn.mock.calls[1][0];
    expect(builderTask).toContain('newer content');
    expect(builderTask).not.toContain('older content');
    // The architect's own record wins over the start baseline.
    expect(f.stored()._inputs?.architect?.attemptedAt).not.toBe(OLD);
  });

  it('dates the baselines from the meta as read at sequence start', async () => {
    // Built before 0.21, owing its builder: the build stamps _generatedAt.
    f.write(owingBuilder());
    f.answer(BUILD, 'feedback');
    await f.run();
    const inputs = f.stored()._inputs;
    // Edits during the build stay detectable: not the build's end time.
    expect(inputs?.architect?.attemptedAt).toBe(OLD);
    expect(f.stored()._generatedAt).not.toBe(OLD);
    // The build wrote its own record, which the baseline does not replace.
    expect(inputs?.builder?.brief).toBe(hashText('brief'));
  });

  it('writes the baselines a pre-0.21 meta lacks once its phases ran', async () => {
    f.write({
      _builder: 'brief',
      _content: 'content',
      _generatedAt: OLD,
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    f.answer('feedback');
    await f.run();
    const inputs = f.stored()._inputs;
    expect(inputs?.architect?.attemptedAt).toBe(OLD);
    expect(inputs?.builder?.startedAt).toBe(OLD);
    expect(inputs?.builder).not.toHaveProperty('brief');
  });
});
