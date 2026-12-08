/**
 * Tests for the sequence runner's checks, in Decision 248's order (0.21.0
 * Dev Plan task 39; Decisions 227, 248, 263, 265(c), 275(d)): still a
 * meta, already guarded, a manual trigger on a rejected meta, scheduled and
 * `_disabled`, empty scope, another holder's `.lock`, and owing nothing.
 *
 * @module orchestrator/runSequence.checks.test
 */

import { existsSync, rmSync, writeFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  it('skips a meta deleted since it was queued, at info', async () => {
    rmSync(`${f.metaPath}/meta.json`);
    const result = await f.run();
    expect(result.outcome).toBe('deleted');
    expect(f.logger.info).toHaveBeenCalledTimes(1);
    expect(f.spawn).not.toHaveBeenCalled();
  });

  it('skips a meta already in the guard, at info, and leaves it held', async () => {
    f.write(owingCritic());
    f.guard.enter(f.owner);
    const result = await f.run();
    expect(result.outcome).toBe('guarded');
    expect(f.logger.info).toHaveBeenCalledTimes(1);
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.guard.has(f.metaPath)).toBe(true);
  });

  it('holds the meta in the guard for the sequence, then releases it', async () => {
    f.write(owingCritic());
    let held = false;
    f.spawn.mockImplementation(() => {
      held = f.guard.has(f.owner);
      return Promise.resolve({ output: 'feedback' });
    });
    await f.run();
    expect(held).toBe(true);
    expect(f.guard.size).toBe(0);
  });

  it('lifts a rejected meta on a manual trigger, with a fresh count', async () => {
    f.write({
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
      _emptyBrief: { attempts: 3, outputChars: 0 },
    });
    f.answer('');
    const result = await f.run('manual');
    expect(f.spawned()).toEqual(['ARCHITECT']);
    expect(result.error?.code).toBe('EMPTY_BRIEF');
    // A fresh count: this attempt is the first.
    expect(f.stored()._emptyBrief?.attempts).toBe(1);
  });

  it('leaves a rejected meta alone on a scheduled pick', async () => {
    f.write({
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
    });
    const result = await f.run('scheduled');
    expect(result.outcome).toBe('owesNothing');
    expect(f.stored()._error?.code).toBe('EMPTY_BRIEF_REJECTED');
  });

  it('skips a disabled meta on a scheduled pick, but runs it manually', async () => {
    f.write(owingCritic({ _disabled: true }));
    expect((await f.run('scheduled')).outcome).toBe('disabled');
    expect(f.spawn).not.toHaveBeenCalled();

    f.answer('feedback');
    expect((await f.run('manual')).outcome).toBe('ran');
    expect(f.spawned()).toEqual(['CRITIC']);
  });

  it('settles an empty scope, keeping _content (Decision 265(c))', async () => {
    f.scope.length = 0;
    f.write(owingCritic());
    const result = await f.run();
    expect(result.outcome).toBe('settled');
    expect(f.spawn).not.toHaveBeenCalled();
    const meta = f.stored();
    expect(meta._phaseState).toEqual(fresh);
    expect(meta._content).toBe('content');
    expect(meta._generatedAt).not.toBe(OLD);
  });

  it('ends at info when another holder has the .lock (Decision 275(d))', async () => {
    f.write(owingCritic());
    // Written by another process: an active lock this one did not acquire.
    writeFileSync(
      `${f.metaPath}/.lock`,
      JSON.stringify({ _lockPid: 1, _lockStartedAt: new Date().toISOString() }),
    );
    const result = await f.run();
    expect(result.outcome).toBe('locked');
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Meta is locked by another holder; sequence ended',
    );
    expect(f.logger.warn).not.toHaveBeenCalled();
  });

  it('ends at the lock before checking what the meta owes', async () => {
    f.write(owingCritic({ _phaseState: fresh }));
    writeFileSync(
      `${f.metaPath}/.lock`,
      JSON.stringify({ _lockPid: 1, _lockStartedAt: new Date().toISOString() }),
    );
    const result = await f.run();
    expect(result.outcome).toBe('locked');
    expect(f.logger.warn).not.toHaveBeenCalled();
  });

  it('waits for a lock this service holds, then runs (Q74)', async () => {
    f.write(owingCritic());
    // Tier 2 or POST /synthesize in this process holds it briefly.
    writeFileSync(
      `${f.metaPath}/.lock`,
      JSON.stringify({
        _lockPid: process.pid,
        _lockStartedAt: new Date().toISOString(),
      }),
    );
    setTimeout(() => {
      rmSync(`${f.metaPath}/.lock`);
    }, 150);
    f.answer('feedback');
    expect((await f.run()).outcome).toBe('ran');
    expect(f.spawned()).toEqual(['CRITIC']);
  });

  it('neither lifts nor settles under another holder’s lock', async () => {
    const foreign = () => {
      writeFileSync(
        `${f.metaPath}/.lock`,
        JSON.stringify({
          _lockPid: 1,
          _lockStartedAt: new Date().toISOString(),
        }),
      );
    };
    const rejected: MetaJson = {
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
    };
    f.write(rejected);
    foreign();
    expect((await f.run('manual')).outcome).toBe('locked');
    expect(f.spawn).not.toHaveBeenCalled();
    expect(f.stored()).toEqual(rejected);

    f.scope.length = 0;
    f.write(owingCritic());
    foreign();
    expect((await f.run()).outcome).toBe('locked');
    expect(f.stored()._phaseState?.critic).toBe('pending');
  });

  it('leaves no .lock behind after a settle', async () => {
    f.scope.length = 0;
    f.write(owingCritic());
    await f.run();
    expect(existsSync(`${f.metaPath}/.lock`)).toBe(false);
  });

  it('leaves no .lock behind after a lift that runs no phase', async () => {
    f.write({
      _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
      _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'x' },
    });
    const controller = new AbortController();
    controller.abort();
    const result = await f.run('manual', { signal: controller.signal });
    expect(result.outcome).toBe('aborted');
    expect(f.stored()._error).toBeUndefined();
    expect(existsSync(`${f.metaPath}/.lock`)).toBe(false);
  });

  it('warns and skips next tick when a scheduled pick owes nothing (227)', async () => {
    f.write(owingCritic({ _phaseState: fresh }));
    const skipNextTick = vi.fn();
    const result = await f.run('scheduled', { skipNextTick });
    expect(result.outcome).toBe('owesNothing');
    expect(f.logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Picked meta owes no phase; skipped next tick',
    );
    expect(skipNextTick).toHaveBeenCalledWith(f.metaPath);
  });

  it('logs at info when a manual trigger owes nothing, with no skip', async () => {
    f.write(owingCritic({ _phaseState: fresh }));
    const skipNextTick = vi.fn();
    const result = await f.run('manual', { skipNextTick });
    expect(result.outcome).toBe('owesNothing');
    expect(f.logger.warn).not.toHaveBeenCalled();
    expect(f.logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ path: f.metaPath }),
      'Triggered meta owes no phase',
    );
    expect(skipNextTick).not.toHaveBeenCalled();
  });
});
