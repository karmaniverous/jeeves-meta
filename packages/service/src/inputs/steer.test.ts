import { describe, expect, it } from 'vitest';

import { effectiveSteer, ownSteer } from './steer.js';

describe('effectiveSteer', () => {
  it("uses the meta's own steer over defaultSteer", () => {
    expect(effectiveSteer({ _steer: 'own' }, { defaultSteer: 'all' })).toBe(
      'own',
    );
  });

  it('falls back to defaultSteer when the meta has none', () => {
    expect(effectiveSteer({}, { defaultSteer: 'all' })).toBe('all');
  });

  it('treats a blank own steer as none', () => {
    expect(effectiveSteer({ _steer: '  ' }, { defaultSteer: 'all' })).toBe(
      'all',
    );
  });

  it('is undefined with no steer and a blank or unset defaultSteer', () => {
    expect(effectiveSteer({}, {})).toBeUndefined();
    expect(effectiveSteer({}, { defaultSteer: '\n' })).toBeUndefined();
  });
});

describe('ownSteer', () => {
  it('ignores defaultSteer and blank steers', () => {
    expect(ownSteer({ _steer: 'own' })).toBe('own');
    expect(ownSteer({ _steer: '' })).toBeUndefined();
    expect(ownSteer({})).toBeUndefined();
  });
});
