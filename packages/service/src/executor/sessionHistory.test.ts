/**
 * Reading a session's history (0.21.0 Dev Plan task 34; Decisions 288,
 * 292(b)).
 *
 * @module executor/sessionHistory.test
 */

import { describe, expect, it } from 'vitest';

import { assistant, toolCall, wrappedToolCall } from '../test/fakeGateway.js';
import {
  type HistoryMessage,
  historyTimedOut,
  isYielded,
  lastAssistantText,
  messageText,
} from './sessionHistory.js';

const text = (t: string): HistoryMessage => ({
  role: 'assistant',
  content: [{ type: 'text', text: t }],
});
const asMessages = (...m: unknown[]) => m as HistoryMessage[];

describe('messageText', () => {
  it.each([
    [undefined, undefined],
    ['plain', 'plain'],
    ['ANNOUNCE_SKIP', undefined],
    [' ANNOUNCE_SKIP\n', undefined],
    [
      [
        { type: 'text', text: 'a' },
        { type: 'toolCall' },
        { type: 'text', text: 'b' },
      ],
      'a\nb',
    ],
    [[{ type: 'toolCall', name: 'write' }], undefined],
  ])('%j → %j', (content, expected) => {
    expect(messageText(content)).toBe(expected);
  });
});

describe('lastAssistantText', () => {
  it('takes the last assistant message that has text', () => {
    expect(
      lastAssistantText(
        asMessages(
          text('first'),
          text('second'),
          { role: 'user', content: 'later' },
          { role: 'assistant', content: 'ANNOUNCE_SKIP' },
        ),
      ),
    ).toBe('second');
    expect(lastAssistantText(asMessages({ role: 'user', content: 'x' }))).toBe(
      undefined,
    );
  });
});

describe('historyTimedOut', () => {
  it('reads only a last assistant message with stopReason timeout', () => {
    expect(historyTimedOut([])).toBe(false);
    expect(
      historyTimedOut(asMessages({ role: 'assistant', stopReason: 'timeout' })),
    ).toBe(true);
    expect(
      historyTimedOut(asMessages({ role: 'assistant', stopReason: 'endTurn' })),
    ).toBe(false);
    expect(
      historyTimedOut(asMessages({ role: 'user', stopReason: 'timeout' })),
    ).toBe(false);
  });
});

describe('isYielded', () => {
  it.each([
    [
      'a direct sessions_yield call',
      [assistant(toolCall('sessions_yield'))],
      true,
    ],
    [
      'a wrapped sessions_yield call',
      [assistant(wrappedToolCall('sessions_yield'))],
      true,
    ],
    [
      'a later user message',
      [assistant(toolCall('sessions_yield')), { role: 'user', content: 'x' }],
      true,
    ],
    [
      'a later assistant message',
      [assistant(toolCall('sessions_yield')), text('done')],
      false,
    ],
    ['another tool', [assistant(toolCall('write'))], false],
    [
      'a wrapped call to another tool',
      [assistant(wrappedToolCall('sessions_spawn'))],
      false,
    ],
    [
      'a text message',
      [{ role: 'assistant', content: 'sessions_yield' }],
      false,
    ],
    ['no assistant message', [{ role: 'user', content: 'x' }], false],
  ])('%s → %s', (_name, messages, expected) => {
    expect(isYielded(messages as HistoryMessage[])).toBe(expected);
  });
});
