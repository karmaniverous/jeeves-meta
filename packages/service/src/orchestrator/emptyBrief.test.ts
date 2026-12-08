/**
 * The empty-brief failure record (0.21.0 Dev Plan task 32; Decisions 234,
 * 236, 265(a)).
 *
 * @module orchestrator/emptyBrief.test
 */

import { describe, expect, it } from 'vitest';

import { emptyBriefFailure, isEmptyBrief } from './emptyBrief.js';

describe('isEmptyBrief', () => {
  it.each([
    ['', true],
    [' \n\t', true],
    ['x', false],
    ['  brief  ', false],
  ])('%j → %s', (brief, empty) => {
    expect(isEmptyBrief(brief)).toBe(empty);
  });
});

describe('emptyBriefFailure', () => {
  it('counts from the stored attempts', () => {
    const failure = emptyBriefFailure(
      { _emptyBrief: { attempts: 1, outputChars: 0 } },
      3,
      7,
      3,
    );
    expect(failure._emptyBrief).toEqual({
      attempts: 2,
      outputChars: 3,
      tokens: 7,
    });
    expect(failure._error).toEqual({
      step: 'architect',
      code: 'EMPTY_BRIEF',
      message:
        'Architect returned an empty brief (3 characters, 7 tokens): ' +
        '2 of 3 consecutive empty briefs',
    });
  });

  it('rejects when attempts reach the limit, not before', () => {
    const at = (stored: number, retries: number) =>
      emptyBriefFailure(
        { _emptyBrief: { attempts: stored, outputChars: 0 } },
        0,
        undefined,
        retries,
      )._error.code;
    expect(at(1, 3)).toBe('EMPTY_BRIEF');
    expect(at(2, 3)).toBe('EMPTY_BRIEF_REJECTED');
    expect(at(5, 3)).toBe('EMPTY_BRIEF_REJECTED');
  });

  it('leaves tokens out when the gateway reported none', () => {
    const failure = emptyBriefFailure({}, 0, undefined, 1);
    expect(failure._emptyBrief).toEqual({ attempts: 1, outputChars: 0 });
    expect(failure._error.message).toBe(
      'Architect returned an empty brief (0 characters, unknown tokens): ' +
        '1 of 1 consecutive empty briefs; rejected until an architect ' +
        'input changes or a manual trigger',
    );
  });

  it('defaults the limit to 3 when the config has none', () => {
    const codes = [0, 1, 2].map(
      (stored) =>
        emptyBriefFailure(
          stored ? { _emptyBrief: { attempts: stored, outputChars: 0 } } : {},
          0,
          undefined,
        )._error.code,
    );
    expect(codes).toEqual([
      'EMPTY_BRIEF',
      'EMPTY_BRIEF',
      'EMPTY_BRIEF_REJECTED',
    ]);
  });
});
