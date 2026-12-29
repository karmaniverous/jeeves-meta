/**
 * Tests for what the sequence runner checks before a phase (Decisions 227,
 * 248, 263, 265(c), 275(d)), and that it always lets go of the meta.
 *
 * @module orchestrator/runSequence.checks.test
 */

import { existsSync, writeFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { MetaJson, PhaseState } from '../schema/index.js';
import {
  makeSequenceFixture,
  type SequenceFixture,
} from '../test/sequenceFixture.js';

const fresh: PhaseState = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
};
const OLD = '2026-01-01T00:00:00.000Z';

let f: SequenceFixture;

/** A built meta that owes only its critic. */
const owingCritic = (overrides: Partial<MetaJson> = {}): MetaJson => ({
  _builder: 'brief',
  _content: 'content',
  _generatedAt: OLD,
  _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
  ...overrides,
});

beforeEach(() => {
  f = makeSequenceFixture();
});

afterEach(() => {
  f.cleanup();
});

describe('the runner’s checks', () => {
  it(
    'holds the meta in the guard for the sequence, then releases it',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'After one rebuild a meta counts as still running, so it is never rebuilt until a restart.',
      },
    },
    async () => {
      f.write(owingCritic());
      let held = false;
      f.spawn.mockImplementation(() => {
        held = f.guard.has(f.owner);
        return Promise.resolve({ output: 'feedback' });
      });
      await f.run();
      expect(held).toBe(true);
      expect(f.guard.size).toBe(0);
    },
  );

  it(
    'skips a disabled meta on a scheduled pick, but runs it manually',
    {
      meta: {
        harm: 'unwanted-run',
        catches:
          'A meta switched off while it waits in the queue is still rebuilt.',
      },
    },
    async () => {
      f.write(owingCritic({ _disabled: true }));
      expect((await f.run('scheduled')).outcome).toBe('disabled');
      expect(f.spawn).not.toHaveBeenCalled();

      f.answer('feedback');
      expect((await f.run('manual')).outcome).toBe('ran');
      expect(f.spawned()).toEqual(['CRITIC']);
    },
  );

  it(
    'settles an empty scope, keeping _content (Decision 265(c))',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A meta whose files are gone is rebuilt from nothing, over its existing content.',
      },
    },
    async () => {
      f.scope.length = 0;
      f.write(owingCritic());
      const result = await f.run();
      expect(result.outcome).toBe('settled');
      expect(f.spawn).not.toHaveBeenCalled();
      const meta = f.stored();
      expect(meta._phaseState).toEqual(fresh);
      expect(meta._content).toBe('content');
      expect(meta._generatedAt).not.toBe(OLD);
    },
  );

  it(
    'ends at info when another holder has the .lock (Decision 275(d))',
    {
      meta: {
        harm: 'data-loss',
        catches:
          'A rebuild starts while another process is rebuilding the same meta, and overwrites its result.',
      },
    },
    async () => {
      f.write(owingCritic());
      // Written by another process: an active lock this one did not acquire.
      writeFileSync(
        `${f.metaPath}/.lock`,
        JSON.stringify({
          _lockPid: 1,
          _lockStartedAt: new Date().toISOString(),
        }),
      );
      const result = await f.run();
      expect(result.outcome).toBe('locked');
      expect(f.spawn).not.toHaveBeenCalled();
      expect(f.logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ path: f.metaPath }),
        'Meta is locked by another process; sequence ended',
      );
      expect(f.logger.warn).not.toHaveBeenCalled();
    },
  );

  it(
    'leaves no .lock behind after a settle',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A meta settled as empty stays locked, so it is not rebuilt when files come back.',
      },
    },
    async () => {
      f.scope.length = 0;
      f.write(owingCritic());
      await f.run();
      expect(existsSync(`${f.metaPath}/.lock`)).toBe(false);
    },
  );

  it(
    'leaves no .lock behind after a lift that runs no phase',
    {
      meta: {
        harm: 'silent-failure',
        catches:
          'A rejected meta that was triggered by hand stays locked, so it is never rebuilt.',
      },
    },
    async () => {
      // Lifted, then settled: its scope is empty, so no phase runs.
      f.scope.length = 0;
      f.write({
        _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
        _error: {
          step: 'architect',
          code: 'EMPTY_BRIEF_REJECTED',
          message: 'x',
        },
      });
      const result = await f.run('manual');
      expect(result.outcome).toBe('settled');
      expect(f.stored()._error).toBeUndefined();
      expect(existsSync(`${f.metaPath}/.lock`)).toBe(false);
    },
  );
});
