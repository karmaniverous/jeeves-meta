import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { EMPTY_HASH, hashCrossRefs, hashText } from './hash.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('hashText', () => {
  it('hashes an absent value as the empty string', () => {
    expect(EMPTY_HASH).toBe('');
    expect(hashText(undefined)).toBe('');
  });

  it('hashes present text, the empty string included, with SHA-256', () => {
    expect(hashText('abc')).toBe(sha('abc'));
    expect(hashText('')).toBe(sha(''));
    expect(hashText('')).not.toBe(EMPTY_HASH);
  });
});

describe('hashCrossRefs', () => {
  it('ignores order and duplicates', () => {
    expect(hashCrossRefs(['b', 'a', 'b'])).toBe(hashCrossRefs(['a', 'b']));
    expect(hashCrossRefs(['a', 'b'])).toBe(sha('a\nb'));
  });

  it('hashes no declaration and an empty one as the empty string', () => {
    expect(hashCrossRefs(undefined)).toBe(EMPTY_HASH);
    expect(hashCrossRefs([])).toBe(EMPTY_HASH);
  });

  it('changes when a reference is added', () => {
    expect(hashCrossRefs(['a'])).not.toBe(hashCrossRefs(['a', 'b']));
  });
});
