/**
 * The 0.21.0 departures from the 0.19.0 replay baseline, as of PR C1
 * (0.21.0 Dev Plan task 23; Decisions 270, 289, 293): #247's 404, the
 * `errorCode` of `GET /metas` items, the `inputStatus` fields of
 * `/preview`, the owed-phase rule's changes, and the ranking's (failed
 * metas last, ties by path). Any other 0.21.0 departure fails here until
 * this list names it.
 *
 * @module api/departures021.test
 */

import { describe, expect, it } from 'vitest';

import { type BodyChange, WIRE_DEPARTURES } from '../test/wire/departures.js';

/** The 0.21.0 items: a 2xx body change, or #247's 404. */
const ITEMS_021 = new Set(['body', 'unknown-meta']);

/** Scenario → changed paths, for one body-change item. */
function bodyChanges(change: BodyChange): Record<string, readonly string[]> {
  return Object.fromEntries(
    Object.entries(WIRE_DEPARTURES).flatMap(([name, d]) => {
      const paths = d?.changed?.[change];
      return paths ? [[name, paths]] : [];
    }),
  );
}

describe('0.21.0 departures (PR C1)', () => {
  it('lists exactly one 404: POST /synthesize for an unknown meta', () => {
    const notFound = Object.entries(WIRE_DEPARTURES).filter(
      ([, d]) => d?.item === 'unknown-meta',
    );
    expect(notFound).toEqual([
      [
        'synthesize unknown meta',
        expect.objectContaining({ status: 404, code: 'META_NOT_FOUND' }),
      ],
    ]);
  });

  it('lists errorCode on every replayed default GET /metas body', () => {
    const errorCodes = ['metas.*.errorCode'];
    expect(bodyChanges('error-code')).toEqual({
      listMetas: errorCodes,
      'listMetas pathPrefix': errorCodes,
      'listMetas hasError': errorCodes,
      'listMetas locked': errorCodes,
      'listMetas disabled': errorCodes,
    });
  });

  it('lists the two inputStatus fields on both preview bodies', () => {
    const fields = [
      'inputStatus.scopeEdited',
      'inputStatus.childContentChanged',
    ];
    expect(bodyChanges('input-status')).toEqual({
      'preview targeted': fields,
      'preview corpus-wide': fields,
    });
  });

  it('lists the ranking change on the automatic layer only (283, 294)', () => {
    expect(bodyChanges('ranking')).toEqual({
      'queue empty': ['automatic'],
      'queue pending and current': ['automatic'],
    });
  });

  it('lists the owed-phase changes of Decisions 289 and 293 only', () => {
    expect(bodyChanges('owed-phase')).toEqual({
      status: ['health.nextPhase'],
      'queue empty': ['automatic'],
      'queue pending and current': ['automatic'],
      listMetas: ['metas.2.owedPhase'],
      'listMetas hasError': ['metas.0.owedPhase'],
    });
  });

  it('has no 0.21.0 departure outside those items', () => {
    const all021 = Object.entries(WIRE_DEPARTURES)
      .filter(([, d]) => d && ITEMS_021.has(d.item))
      .map(([name]) => name)
      .sort();
    expect(all021).toEqual(
      [
        'synthesize unknown meta',
        'listMetas',
        'listMetas pathPrefix',
        'listMetas hasError',
        'listMetas locked',
        'listMetas disabled',
        'preview targeted',
        'preview corpus-wide',
        'status',
        'queue empty',
        'queue pending and current',
      ].sort(),
    );
    for (const [, d] of Object.entries(WIRE_DEPARTURES)) {
      if (d?.item !== 'body') continue;
      for (const key of Object.keys(d.changed ?? {}))
        expect([
          'owed-phase',
          'error-code',
          'input-status',
          'ranking',
        ]).toContain(key);
    }
  });
});
