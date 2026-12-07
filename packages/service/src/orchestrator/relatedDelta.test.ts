import { describe, expect, it } from 'vitest';

import { hashText } from '../inputs/hash.js';
import type { RelatedMeta } from '../inputs/index.js';
import type { MetaJson } from '../schema/index.js';
import { deltaSince, newToBuild } from './relatedDelta.js';

const T1 = '2026-04-01T00:00:00.000Z';
const T2 = '2026-05-01T00:00:00.000Z';

const rel = (path: string, content?: string, generatedAt?: string) =>
  ({ path, content, changedAt: generatedAt, generatedAt }) as RelatedMeta;

const recorded: MetaJson = {
  _content: 'c',
  _inputs: {
    builder: {
      startedAt: T1,
      childContent: { '/same': hashText('same'), '/gone': hashText('x') },
      crossRefContent: { '/x': hashText('x') },
    },
  },
};

describe('newToBuild', () => {
  it('treats everything as new for a meta never built', () => {
    expect(
      newToBuild({ _builder: 'b' }, 'childContent', T2)(rel('/a', 'a', T1)),
    ).toBe(true);
  });

  it('compares hashes with the builder record', () => {
    const isNew = newToBuild(recorded, 'childContent', undefined);
    expect(isNew(rel('/same', 'same'))).toBe(false);
    expect(isNew(rel('/same', 'changed'))).toBe(true);
    expect(isNew(rel('/added', 'added'))).toBe(true);
    expect(isNew(rel('/gone'))).toBe(true);
  });

  it('uses the record matching the kind', () => {
    const isNew = newToBuild(recorded, 'crossRefContent', undefined);
    expect(isNew(rel('/x', 'x'))).toBe(false);
    expect(isNew(rel('/same', 'same'))).toBe(true);
  });

  it('falls back to the previous build time for a pre-0.21 meta', () => {
    const isNew = newToBuild({ _content: 'c' }, 'childContent', T1);
    expect(isNew(rel('/later', 'l', T2))).toBe(true);
    expect(isNew(rel('/earlier', 'e', '2026-03-01T00:00:00.000Z'))).toBe(false);
    expect(isNew(rel('/never', undefined, undefined))).toBe(true);
  });

  it('treats everything as new with no record and no previous build time', () => {
    expect(
      newToBuild(
        { _content: 'c' },
        'childContent',
        undefined,
      )(rel('/a', 'a', T1)),
    ).toBe(true);
  });
});

describe('deltaSince', () => {
  it("is the builder record's start, else _generatedAt, for a built meta", () => {
    expect(deltaSince(recorded)).toBe(T1);
    expect(deltaSince({ _content: 'c', _generatedAt: T2 })).toBe(T2);
  });

  it('is undefined for a meta never built, so every file is new', () => {
    expect(deltaSince({ _builder: 'b', _generatedAt: T2 })).toBeUndefined();
  });
});
