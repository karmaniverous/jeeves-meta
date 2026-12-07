/**
 * When the builder may decline, and when its prompt offers it (0.21.0 Dev
 * Plan task 35; Decisions 255, 273(a), 282(a)).
 *
 * @module orchestrator/builderDecline.test
 */

import { describe, expect, it } from 'vitest';

import { hashText } from '../inputs/index.js';
import type { MetaContext } from '../interfaces/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import { buildBuilderTask } from './buildBuilderTask.js';
import {
  declineAllowed,
  declinedPhaseState,
  declineUpdates,
  offerDecline,
} from './builderDecline.js';

/** A meta whose last build ran with its current brief. */
const built = (overrides: Partial<MetaJson> = {}): MetaJson => ({
  _builder: 'brief',
  _content: 'content',
  _inputs: {
    builder: {
      startedAt: '2026-12-01T00:00:00.000Z',
      brief: hashText('brief'),
      childContent: {},
      crossRefContent: {},
    },
  },
  ...overrides,
});

describe('declineAllowed', () => {
  it.each<[string, MetaJson, boolean]>([
    ['an unchanged brief over _content', built(), true],
    ['a changed brief', built({ _builder: 'new brief' }), false],
    ['no _content', built({ _content: undefined }), false],
    ['empty _content', built({ _content: '' }), false],
    ['no brief record (pre-0.21)', built({ _inputs: {} }), false],
    ['no _builder', built({ _builder: undefined }), false],
    [
      'no _builder, recorded as an absent brief',
      built({
        _builder: undefined,
        _inputs: {
          builder: {
            startedAt: '2026-12-01T00:00:00.000Z',
            brief: hashText(undefined),
            childContent: {},
            crossRefContent: {},
          },
        },
      }),
      false,
    ],
  ])('%s → %s', (_name, meta, allowed) => {
    expect(declineAllowed(meta)).toBe(allowed);
  });
});

describe('offerDecline and the builder prompt', () => {
  const config = { maxLines: 500 } as MetaConfig;
  const ctx: MetaContext = {
    path: '/owner/.meta',
    scopeFiles: [],
    deltaFiles: [],
    childMetas: {},
    crossRefMetas: {},
    previousContent: 'content',
    previousFeedback: null,
    steer: null,
    previousState: null,
    archives: [],
  };
  const invalid = {
    _error: { step: 'builder' as const, code: 'INVALID_DECLINE', message: 'x' },
  };

  it.each<[string, MetaJson, boolean]>([
    ['allowed', built(), true],
    ['not allowed', built({ _builder: 'new brief' }), false],
    ['allowed, after an INVALID_DECLINE', built(invalid), false],
    [
      'allowed, after another error',
      built({ _error: { step: 'builder', code: 'FAILED', message: 'x' } }),
      true,
    ],
  ])('%s → offered %s', (_name, meta, offered) => {
    expect(offerDecline(meta)).toBe(offered);
    const task = buildBuilderTask(ctx, meta, config);
    expect(task.includes('## DECLINING')).toBe(offered);
    expect(task.includes('"_unchanged": true')).toBe(offered);
  });
});

describe('what a decline writes', () => {
  it('sets builder and critic fresh, a failed critic included', () => {
    expect(
      declinedPhaseState({
        architect: 'fresh',
        builder: 'running',
        critic: 'failed',
      }),
    ).toEqual({ architect: 'fresh', builder: 'fresh', critic: 'fresh' });
  });

  it('bumps _generatedAt, counts the cycle and clears the error', () => {
    const before = Date.now();
    const updates = declineUpdates(built({ _synthesisCount: 4 }));
    expect(updates._synthesisCount).toBe(5);
    expect(Date.parse(updates._generatedAt!)).toBeGreaterThanOrEqual(before);
    expect('_error' in updates && updates._error === undefined).toBe(true);
    expect(declineUpdates(built())._synthesisCount).toBe(1);
  });
});
