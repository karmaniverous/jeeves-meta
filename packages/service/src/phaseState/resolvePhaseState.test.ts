import { describe, expect, it } from 'vitest';

import type { MetaJson, PhaseState } from '../schema/meta.js';
import {
  hasBrief,
  isRejected,
  resolvePhaseState,
} from './resolvePhaseState.js';

const config = { architectEvery: 10 };

const fresh: PhaseState = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
};

const architectOwed: PhaseState = {
  architect: 'pending',
  builder: 'stale',
  critic: 'stale',
};

function makeMeta(overrides: Partial<MetaJson> = {}): MetaJson {
  return {
    _generatedAt: new Date(Date.now() - 3600_000).toISOString(),
    _content: 'content',
    _builder: 'brief',
    ...overrides,
  };
}

const rejected = (code = 'EMPTY_BRIEF_REJECTED'): MetaJson =>
  makeMeta({
    _builder: undefined,
    _content: undefined,
    _phaseState: { architect: 'failed', builder: 'stale', critic: 'stale' },
    _error: { step: 'architect', code, message: 'empty brief' },
  });

describe('resolvePhaseState', () => {
  it('keeps a fully-fresh meta fresh below architectEvery', () => {
    const meta = makeMeta({ _synthesisCount: 9, _phaseState: fresh });
    expect(resolvePhaseState(meta, config)).toEqual({
      phaseState: fresh,
      owedPhase: null,
      reasons: [],
      rejected: false,
    });
  });

  it('owes the architect at architectEvery even though disk says fresh', () => {
    const meta = makeMeta({ _synthesisCount: 10, _phaseState: fresh });
    const result = resolvePhaseState(meta, config);
    expect(result.phaseState).toEqual(architectOwed);
    expect(result.owedPhase).toBe('architect');
    expect(result.reasons).toEqual(['architectEvery']);
    // Pure: the persisted state is not mutated.
    expect(meta._phaseState).toEqual(fresh);
  });

  it('applies architectEvery only to a fully-fresh meta (Decision 162)', () => {
    const meta = makeMeta({
      _synthesisCount: 10,
      _phaseState: { architect: 'fresh', builder: 'fresh', critic: 'pending' },
    });
    const result = resolvePhaseState(meta, config);
    expect(result.owedPhase).toBe('critic');
    expect(result.reasons).toEqual([]);
  });

  it('applies architectEvery only to a meta with persisted _phaseState', () => {
    const meta = makeMeta({ _synthesisCount: 10, _feedback: 'ok' });
    const result = resolvePhaseState(meta, config);
    expect(result.owedPhase).toBeNull();
    expect(result.reasons).toEqual([]);
  });

  it('retries a failed phase instead of forcing the architect', () => {
    const meta = makeMeta({
      _synthesisCount: 10,
      _phaseState: { architect: 'fresh', builder: 'failed', critic: 'stale' },
    });
    const result = resolvePhaseState(meta, config);
    expect(result.phaseState).toEqual({
      architect: 'fresh',
      builder: 'pending',
      critic: 'stale',
    });
    expect(result.owedPhase).toBe('builder');
  });

  it('retries a failed architect whose error is not a rejection', () => {
    const result = resolvePhaseState(rejected('EMPTY_BRIEF'), config);
    expect(result.rejected).toBe(false);
    expect(result.owedPhase).toBe('architect');
    expect(result.phaseState.architect).toBe('pending');
  });

  it('owes nothing for a rejected meta and keeps its stored state', () => {
    const meta = rejected();
    expect(resolvePhaseState(meta, config)).toEqual({
      phaseState: meta._phaseState,
      owedPhase: null,
      reasons: [],
      rejected: true,
    });
  });

  it('owes the architect when there is no brief (firstRun)', () => {
    const meta = makeMeta({ _builder: undefined, _phaseState: fresh });
    const result = resolvePhaseState(meta, config);
    expect(result.phaseState).toEqual(architectOwed);
    expect(result.reasons).toEqual(['firstRun']);
  });

  it('treats a whitespace-only brief as none, whatever the phase state', () => {
    const meta = makeMeta({
      _builder: ' \n\t',
      _phaseState: { architect: 'fresh', builder: 'pending', critic: 'stale' },
    });
    const result = resolvePhaseState(meta, config);
    expect(result.owedPhase).toBe('architect');
    expect(result.phaseState).toEqual(architectOwed);
    expect(result.reasons).toEqual(['firstRun']);
  });

  it('leaves a running architect running when there is no brief', () => {
    const running: PhaseState = {
      architect: 'running',
      builder: 'stale',
      critic: 'stale',
    };
    const meta = makeMeta({ _builder: undefined, _phaseState: running });
    const result = resolvePhaseState(meta, config);
    expect(result.phaseState).toEqual(running);
    expect(result.reasons).toEqual(['firstRun']);
  });

  it('owes the architect for a never-synthesized meta', () => {
    const meta: MetaJson = {};
    const result = resolvePhaseState(meta, config);
    expect(result.phaseState).toEqual(architectOwed);
    expect(result.reasons).toEqual(['firstRun']);
  });
});

describe('isRejected', () => {
  it('needs both a failed architect and the rejection code', () => {
    const meta = rejected();
    expect(isRejected(meta, meta._phaseState!)).toBe(true);
    expect(
      isRejected(meta, { ...meta._phaseState!, architect: 'pending' }),
    ).toBe(false);
    expect(isRejected(rejected('OTHER'), meta._phaseState!)).toBe(false);
  });
});

describe('hasBrief', () => {
  it('is false for a missing, empty or whitespace brief', () => {
    expect(hasBrief({})).toBe(false);
    expect(hasBrief({ _builder: '' })).toBe(false);
    expect(hasBrief({ _builder: '  \n' })).toBe(false);
    expect(hasBrief({ _builder: ' x ' })).toBe(true);
  });
});
