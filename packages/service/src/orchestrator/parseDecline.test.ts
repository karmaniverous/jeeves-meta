/**
 * Parsing a builder decline (0.21.0 Dev Plan task 35; Decisions 235, 247).
 *
 * @module orchestrator/parseDecline.test
 */

import { describe, expect, it } from 'vitest';

import { parseBuilderDecline, parseBuilderOutput } from './parseOutput.js';

describe('parseBuilderDecline', () => {
  it.each<[string, string, { reason: string } | null]>([
    [
      'the JSON form',
      '{"_unchanged": true, "reason": "no change"}',
      { reason: 'no change' },
    ],
    ['exactly ANNOUNCE_SKIP', '  ANNOUNCE_SKIP\n', { reason: 'ANNOUNCE_SKIP' }],
    [
      'a fenced decline after prose',
      'Nothing new.\n```json\n{"_unchanged": true, "reason": "same"}\n```',
      { reason: 'same' },
    ],
    [
      'a decline with a trailing sentinel',
      '{"_unchanged": true, "reason": "r"}\nANNOUNCE_SKIP',
      { reason: 'r' },
    ],
    ['no reason', '{"_unchanged": true}', { reason: '' }],
    [
      'a non-string reason',
      '{"_unchanged": true, "reason": 3}',
      { reason: '' },
    ],
    ['_unchanged not true', '{"_unchanged": "yes", "reason": "r"}', null],
    ['a build', '{"_content": "new"}', null],
    [
      'a decline beside a build',
      '```json\n{"_unchanged": true}\n```\n```json\n{"_content": "b"}\n```',
      null,
    ],
    [
      'a decline object with content',
      '{"_unchanged": true, "_content": "c"}',
      null,
    ],
    ['prose', 'I declined.', null],
  ])('%s', (_name, output, expected) => {
    expect(parseBuilderDecline(output)).toEqual(expected);
  });

  it('leaves builder output parsing as it was', () => {
    expect(parseBuilderOutput('{"_unchanged": true}')).toBeNull();
    expect(
      parseBuilderOutput(
        'x\n```json\n{"_content":"a"}\n```\n```json\n{"_content":"b"}\n```',
      ),
    ).toMatchObject({ content: 'b' });
  });
});
