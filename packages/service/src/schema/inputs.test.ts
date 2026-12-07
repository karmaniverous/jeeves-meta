import { describe, expect, it } from 'vitest';

import { metaJsonSchema } from './meta.js';

const architect = {
  steer: 'h1',
  crossRefs: '',
  attemptedAt: '2026-12-07T00:00:00.000Z',
  childContent: { '/c': 'h2' },
  crossRefContent: {},
};

describe('_inputs and _emptyBrief in metaJsonSchema', () => {
  it('accepts both records, a builder without a brief, and _emptyBrief', () => {
    const meta = {
      _inputs: {
        architect,
        builder: {
          startedAt: '2026-12-07T00:00:00.000Z',
          childContent: {},
          crossRefContent: {},
        },
      },
      _emptyBrief: { attempts: 1, outputChars: 0 },
    };
    expect(metaJsonSchema.parse(meta)).toEqual(meta);
  });

  it('rejects an architect record without attemptedAt', () => {
    const noTime: Partial<typeof architect> = { ...architect };
    delete noTime.attemptedAt;
    expect(
      metaJsonSchema.safeParse({ _inputs: { architect: noTime } }).success,
    ).toBe(false);
  });

  it('rejects a non-ISO start time', () => {
    expect(
      metaJsonSchema.safeParse({
        _inputs: {
          builder: {
            startedAt: 'yesterday',
            childContent: {},
            crossRefContent: {},
          },
        },
      }).success,
    ).toBe(false);
  });

  it('rejects an _emptyBrief with no attempts', () => {
    expect(
      metaJsonSchema.safeParse({ _emptyBrief: { attempts: 0, outputChars: 0 } })
        .success,
    ).toBe(false);
  });
});
