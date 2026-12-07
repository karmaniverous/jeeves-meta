import { describe, expect, it } from 'vitest';

import { contentChanged, latestTime } from './compare.js';

describe('contentChanged', () => {
  it('is false for the same hashes in any key order', () => {
    expect(contentChanged({ a: '1', b: '2' }, { b: '2', a: '1' })).toBe(false);
  });

  it('treats a missing path as the empty hash', () => {
    expect(contentChanged({ a: '' }, {})).toBe(false);
    expect(contentChanged({}, { a: '' })).toBe(false);
  });

  it('is true when a path is added, removed or changed', () => {
    expect(contentChanged({}, { a: '1' })).toBe(true);
    expect(contentChanged({ a: '1' }, {})).toBe(true);
    expect(contentChanged({ a: '1' }, { a: '2' })).toBe(true);
  });
});

describe('latestTime', () => {
  it('returns the latest of the given times', () => {
    expect(
      latestTime('2026-12-01T00:00:00Z', undefined, '2026-12-02T00:00:00.000Z'),
    ).toBe(Date.parse('2026-12-02T00:00:00Z'));
  });

  it('is undefined with no valid time', () => {
    expect(latestTime(undefined, 'not a time')).toBeUndefined();
    expect(latestTime()).toBeUndefined();
  });
});
