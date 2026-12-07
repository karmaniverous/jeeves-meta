import { describe, expect, it } from 'vitest';

import type { MetaJson } from '../schema/index.js';
import { hashRelated, isBuilt, missingBaselines } from './baselines.js';
import { EMPTY_HASH, hashCrossRefs, hashText } from './hash.js';
import type { RelatedMetas } from './related.js';

const NOW = '2026-12-07T12:00:00.000Z';
const BUILT_AT = '2026-12-01T00:00:00.000Z';
const BEFORE = '2026-11-30T00:00:00.000Z';
const AFTER = '2026-12-02T00:00:00.000Z';

const related: RelatedMetas = {
  children: [
    { path: '/c/old', content: 'old child', changedAt: BEFORE },
    { path: '/c/new', content: 'new child', changedAt: AFTER },
    { path: '/c/gone', content: undefined, changedAt: undefined },
  ],
  crossRefs: [{ path: '/x/new', content: 'xref', changedAt: AFTER }],
};

const architect = {
  steer: hashText('own steer'),
  crossRefs: hashCrossRefs(['/x/new']),
  attemptedAt: BUILT_AT,
  childContent: {
    '/c/old': hashText('old child'),
    '/c/new': hashText('new child'),
    '/c/gone': EMPTY_HASH,
  },
  crossRefContent: { '/x/new': hashText('xref') },
};

const preBuilt: MetaJson = {
  _content: 'content',
  _builder: 'brief',
  _steer: 'own steer',
  _crossRefs: ['/x/new'],
  _generatedAt: BUILT_AT,
};

describe('missingBaselines', () => {
  it('writes none for a meta never built and never attempted', () => {
    expect(missingBaselines({}, related, NOW)).toBeUndefined();
  });

  it('writes none for a never-built meta with its own architect record', () => {
    const meta: MetaJson = { _inputs: { architect } };
    expect(missingBaselines(meta, related, NOW)).toBeUndefined();
  });

  it('gives a pre-0.21 built meta both baselines', () => {
    expect(missingBaselines(preBuilt, related, NOW)).toEqual({
      architect,
      builder: {
        startedAt: BUILT_AT,
        // Newer than the meta: recorded as changed (Decision 281).
        childContent: {
          '/c/old': hashText('old child'),
          '/c/new': EMPTY_HASH,
          '/c/gone': EMPTY_HASH,
        },
        crossRefContent: { '/x/new': EMPTY_HASH },
      },
    });
  });

  it('uses the own _steer, not an effective default, for the architect', () => {
    const meta: MetaJson = { ...preBuilt, _steer: undefined };
    expect(missingBaselines(meta, related, NOW)?.architect?.steer).toBe(
      EMPTY_HASH,
    );
  });

  it('hashes a blank own _steer as no steer', () => {
    const meta: MetaJson = { ...preBuilt, _steer: ' ' };
    expect(missingBaselines(meta, related, NOW)?.architect?.steer).toBe(
      EMPTY_HASH,
    );
  });

  it('gives a pre-0.21 meta with a _builder but no _content only the architect baseline', () => {
    const meta: MetaJson = { ...preBuilt, _content: undefined };
    const inputs = missingBaselines(meta, related, NOW);
    expect(inputs?.architect).toEqual(architect);
    expect(inputs?.builder).toBeUndefined();
  });

  it('takes the current time for a meta with no _generatedAt', () => {
    const meta: MetaJson = { ...preBuilt, _generatedAt: undefined };
    const inputs = missingBaselines(meta, related, NOW);
    expect(inputs?.architect?.attemptedAt).toBe(NOW);
    expect(inputs?.builder?.startedAt).toBe(NOW);
    // No meta time to compare with: nothing is recorded as newer.
    expect(inputs?.builder?.childContent['/c/new']).toBe(hashText('new child'));
  });

  it('keeps an existing record and adds only the missing one', () => {
    const builder = {
      startedAt: AFTER,
      brief: hashText('brief'),
      childContent: {},
      crossRefContent: {},
    };
    const meta: MetaJson = { ...preBuilt, _inputs: { builder } };
    expect(missingBaselines(meta, related, NOW)).toEqual({
      architect,
      builder,
    });
  });

  it('writes nothing when both records exist', () => {
    const meta: MetaJson = {
      ...preBuilt,
      _inputs: {
        architect,
        builder: { startedAt: AFTER, childContent: {}, crossRefContent: {} },
      },
    };
    expect(missingBaselines(meta, related, NOW)).toBeUndefined();
  });

  it('does not change the meta it reads', () => {
    const meta: MetaJson = structuredClone(preBuilt);
    missingBaselines(meta, related, NOW);
    expect(meta).toEqual(preBuilt);
  });
});

describe('hashRelated', () => {
  it('compares times as instants, not strings', () => {
    const hashes = hashRelated(
      [{ path: '/a', content: 'a', changedAt: '2026-12-01T00:00:00Z' }],
      '2026-12-01T00:00:00.000Z',
    );
    expect(hashes['/a']).toBe(hashText('a'));
  });
});

describe('isBuilt', () => {
  it('means has _content', () => {
    expect(isBuilt({ _content: 'x' })).toBe(true);
    expect(isBuilt({ _builder: 'brief' })).toBe(false);
  });
});
