import { describe, expect, it } from 'vitest';

import type { MetaContext } from '../interfaces/index.js';
import type { MetaConfig } from '../schema/index.js';
import { buildBuilderTask } from './buildBuilderTask.js';

const config = { maxLines: 500 } as MetaConfig;

const ctx = (overrides: Partial<MetaContext> = {}): MetaContext => ({
  path: '/owner/.meta',
  scopeFiles: [],
  deltaFiles: [],
  childMetas: {},
  crossRefMetas: { '/changed': 'changed content', '/same': 'same content' },
  previousContent: null,
  previousFeedback: null,
  steer: null,
  previousState: null,
  archives: [],
  ...overrides,
});

describe('buildBuilderTask cross-referenced metas', () => {
  it('marks the cross-refs new to this build', () => {
    const task = buildBuilderTask(
      ctx({ newCrossRefs: ['/changed'] }),
      { _builder: 'brief' },
      config,
    );
    expect(task).toContain(
      '### /changed (changed since the last build)\nchanged content',
    );
    expect(task).toContain('### /same\nsame content');
  });

  it('marks none when none is new', () => {
    const task = buildBuilderTask(ctx(), { _builder: 'brief' }, config);
    expect(task).not.toContain('changed since the last build');
    expect(task).toContain('### /changed\nchanged content');
  });
});
