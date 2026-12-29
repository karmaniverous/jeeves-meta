/**
 * Tests for the sequence runner's phase loop (#257; Decisions 220, 239,
 * 250, 276): each owed phase runs once, a finished cycle is archived, and
 * neither a failure nor a change made meanwhile loses data.
 *
 * @module orchestrator/runSequence.cycle.test
 */

import { readdirSync, readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetaJson } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

const OLD = '2026-01-01T00:00:00.000Z';
const BUILD = '{"_content":"built"}';

let f: SequenceFixture;

/** The archived versions of the meta. */
const archived = () =>
  readdirSync(`${f.metaPath}/archive`).map(
    (name) =>
      JSON.parse(
        readFileSync(`${f.metaPath}/archive/${name}`, 'utf8'),
      ) as MetaJson,
  );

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
  it(
    'runs architect, builder and critic back to back, archiving once',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A finished cycle leaves no snapshot, or an empty one, so the version is gone once the next build replaces it.',
      },
    },
    async () => {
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
      expect(archived()).toMatchObject([{ _content: 'built' }]);
    },
  );

  it(
    'never runs a phase twice, even if it is owed again (220)',
    {
      meta: {
        harm: 'money',
        catches:
          'A phase that is owed again as soon as it ends is run over and over in one sequence.',
      },
    },
    async () => {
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
    },
  );

  it(
    'stops at a failure, leaving later phases unchanged',
    {
      meta: {
        harm: 'data-loss',
        catches: 'An answer that is not a build replaces the existing content.',
      },
    },
    async () => {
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
      expect(f.stored()._content).toBe('content');
    },
  );

  it(
    'hands the builder its saved _state and stores the new one',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A meta that is built in steps starts over each time, and overwrites what it gathered.',
      },
    },
    async () => {
      f.write(owingBuilder({ _state: { page: 'seven' } }));
      f.answer('{"_content":"built","_state":{"page":"eight"}}', 'feedback');
      await f.run();
      expect(f.spawn.mock.calls[0][0]).toContain('"page": "seven"');
      expect(f.stored()._state).toEqual({ page: 'eight' });
    },
  );

  it(
    'takes a build that is wrapped in prose and a code block',
    {
      meta: {
        harm: 'money',
        catches:
          'A finished build with a sentence around its JSON is thrown away and paid for again.',
      },
    },
    async () => {
      f.write(owingBuilder());
      f.answer(`Done:\n\`\`\`json\n${BUILD}\n\`\`\`\nBye.`, 'feedback');
      await f.run();
      expect(f.stored()._content).toBe('built');
    },
  );
});

it(
  'hands the brief to the builder and the build to the critic',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A phase runs without what the one before it made, so it works on nothing and is recorded as done.',
    },
  },
  async () => {
    f.answer('a brief', BUILD, 'feedback');
    await f.run();
    expect(f.spawn.mock.calls[1][0]).toContain('a brief');
    expect(f.spawn.mock.calls[2][0]).toContain('EVALUATE\nbuilt\n');
  },
);

it(
  "keeps a meta's settings when the build answers with some of its own",
  {
    meta: {
      harm: 'data-loss',
      catches:
        'A build whose answer has a _steer or _crossRefs in it overwrites what somebody set.',
    },
  },
  async () => {
    f.write(owingBuilder({ _steer: 'mine' }));
    f.answer('{"_content":"built","_steer":"its own"}', 'feedback');
    await f.run();
    expect(f.stored()._steer).toBe('mine');
  },
);

describe('changes during a sequence (Decision 250)', () => {
  it(
    'stops a scheduled sequence when _disabled is set before the next phase',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'A meta switched off during its rebuild still runs the phases left.',
      },
    },
    async () => {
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
    },
  );

  it(
    'runs the next phase with a steer patched meanwhile',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A setting changed while a phase runs is overwritten with its old value.',
      },
    },
    async () => {
      f.write(owingBuilder());
      f.spawn.mockImplementationOnce(() => {
        f.write({ ...f.stored(), _steer: 'patched steer' });
        return Promise.resolve({ output: BUILD });
      });
      f.answer('feedback');
      await f.run();
      expect(f.spawn.mock.calls[1][0]).toContain('patched steer');
      expect(f.stored()._steer).toBe('patched steer');
    },
  );
});
