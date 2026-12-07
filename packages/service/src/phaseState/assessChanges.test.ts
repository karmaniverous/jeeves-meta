import { describe, expect, it } from 'vitest';

import { EMPTY_HASH, hashText } from '../inputs/hash.js';
import type { MetaInputs, MetaJson, PhaseState } from '../schema/index.js';
import { assessChanges, type ObservedInputs } from './assessChanges.js';

const T = '2026-12-01T00:00:00.000Z';
const fresh: PhaseState = {
  architect: 'fresh',
  builder: 'fresh',
  critic: 'fresh',
};
const rejectedState: PhaseState = {
  architect: 'failed',
  builder: 'stale',
  critic: 'stale',
};
const skip = { skipUnchanged: true };

const same: ObservedInputs = {
  structureHash: 'S',
  steer: hashText('steer'),
  crossRefs: 'X',
  childContent: { '/c': hashText('child') },
  crossRefContent: { '/x': hashText('xref') },
  scopeEdited: false,
};

const records: MetaInputs = {
  architect: {
    steer: same.steer,
    crossRefs: same.crossRefs,
    attemptedAt: T,
    childContent: same.childContent,
    crossRefContent: same.crossRefContent,
  },
  builder: {
    startedAt: T,
    brief: hashText('brief'),
    childContent: same.childContent,
    crossRefContent: same.crossRefContent,
  },
};

const built: MetaJson = {
  _content: 'content',
  _builder: 'brief',
  _structureHash: 'S',
  _phaseState: fresh,
};

const rejected: MetaJson = {
  _structureHash: 'S',
  _phaseState: rejectedState,
  _error: { step: 'architect', code: 'EMPTY_BRIEF_REJECTED', message: 'm' },
  _emptyBrief: { attempts: 3, outputChars: 0 },
};

const assess = (
  meta: MetaJson,
  now: Partial<ObservedInputs>,
  config = skip,
  inputs = records,
) =>
  assessChanges(meta, meta._phaseState!, inputs, { ...same, ...now }, config);

describe('assessChanges on a built meta', () => {
  it('finds nothing when every input matches its record', () => {
    expect(assess(built, {})).toEqual({
      phaseState: fresh,
      architectChanges: [],
      builderChanges: [],
      lifted: false,
      patch: {},
    });
  });

  it.each([
    ['structureHash', { structureHash: 'S2' }],
    ['steer', { steer: hashText('new steer') }],
    ['_crossRefs', { crossRefs: 'X2' }],
  ] as const)('invalidates the architect on a %s change', (change, now) => {
    const result = assess(built, now);
    expect(result.architectChanges).toEqual([change]);
    expect(result.phaseState).toEqual({
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    });
  });

  it.each([
    ['scopeEdited', { scopeEdited: true }],
    ['childContent', { childContent: { '/c': hashText('new') } }],
    ['childContent', { childContent: { ...same.childContent, '/new': 'h' } }],
    ['childContent', { childContent: {} }],
    ['crossRefContent', { crossRefContent: { '/x': EMPTY_HASH } }],
  ] as const)('invalidates the builder on a %s change', (change, now) => {
    const result = assess(built, now);
    expect(result.builderChanges).toEqual([change]);
    expect(result.architectChanges).toEqual([]);
    expect(result.phaseState).toEqual({
      architect: 'fresh',
      builder: 'pending',
      critic: 'stale',
    });
  });

  it('invalidates the builder, not the architect, on a progressive meta structure change', () => {
    const result = assess({ ...built, _state: {} }, { structureHash: 'S2' });
    expect(result.architectChanges).toEqual([]);
    expect(result.builderChanges).toEqual(['structureHash']);
    expect(result.phaseState.builder).toBe('pending');
  });

  it('with skipUnchanged false, invalidates the builder when nothing changed', () => {
    const result = assess(built, {}, { skipUnchanged: false });
    expect(result.builderChanges).toEqual(['skipUnchanged']);
    expect(result.phaseState.builder).toBe('pending');
  });

  it('does not compare steer or _crossRefs without an architect record', () => {
    const result = assess(built, { steer: 'other', crossRefs: 'other' }, skip, {
      builder: records.builder,
    });
    expect(result.architectChanges).toEqual([]);
  });
});

describe('assessChanges on a meta never built', () => {
  const unbuilt: MetaJson = { _structureHash: 'S', _phaseState: fresh };

  it('does not compare children or cross-refs, even with a builder record', () => {
    const result = assess(unbuilt, {
      childContent: {},
      crossRefContent: {},
    });
    expect(result.builderChanges).toEqual([]);
  });

  it('ignores skipUnchanged false: there is no build to repeat', () => {
    expect(
      assess(unbuilt, {}, { skipUnchanged: false }).builderChanges,
    ).toEqual([]);
  });
});

describe('assessChanges on a rejected meta', () => {
  const architectOnly: MetaInputs = { architect: records.architect };
  const assessRejected = (now: Partial<ObservedInputs>) =>
    assess(rejected, now, skip, architectOnly);

  it('stays rejected when nothing it ran with changed', () => {
    const result = assessRejected({});
    expect(result.lifted).toBe(false);
    expect(result.phaseState).toEqual(rejectedState);
    expect(result.patch).toEqual({});
  });

  it('stays rejected with skipUnchanged false', () => {
    expect(
      assess(rejected, {}, { skipUnchanged: false }, architectOnly).lifted,
    ).toBe(false);
  });

  it.each([
    ['an own-file edit', { scopeEdited: true }],
    ['a child change', { childContent: { '/c': hashText('grew') } }],
    ['a cross-ref change', { crossRefContent: {} }],
  ] as const)('lifts on %s, keeping the attempt count', (_name, now) => {
    const result = assessRejected(now);
    expect(result.lifted).toBe(true);
    expect(result.phaseState).toEqual({
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    });
    expect(result.patch).toEqual({ _error: undefined });
    expect('_emptyBrief' in result.patch).toBe(false);
  });

  it.each([
    ['a steer change', { steer: hashText('new') }],
    ['a structure change', { structureHash: 'S2' }],
    ['a _crossRefs change', { crossRefs: 'X2' }],
  ] as const)('lifts on %s, resetting the attempt count', (_name, now) => {
    const result = assessRejected(now);
    expect(result.lifted).toBe(true);
    expect(result.patch).toEqual({ _error: undefined, _emptyBrief: undefined });
    expect('_emptyBrief' in result.patch).toBe(true);
  });

  it('marks a fresh builder and critic stale when it lifts', () => {
    const builtRejected: MetaJson = {
      ...rejected,
      _phaseState: { architect: 'failed', builder: 'fresh', critic: 'fresh' },
    };
    const result = assess(builtRejected, { scopeEdited: true });
    expect(result.phaseState).toEqual({
      architect: 'pending',
      builder: 'stale',
      critic: 'stale',
    });
  });

  it('resets the count on a progressive meta structure change (Decision 265(b))', () => {
    const progressive: MetaJson = { ...rejected, _state: {} };
    const result = assess(progressive, { structureHash: 'S2' }, skip, {
      architect: records.architect,
    });
    expect(result.lifted).toBe(true);
    expect('_emptyBrief' in result.patch).toBe(true);
  });

  it('resets the count when an edit and a steer change come together', () => {
    const result = assessRejected({ scopeEdited: true, steer: 'new' });
    expect('_emptyBrief' in result.patch).toBe(true);
  });
});
