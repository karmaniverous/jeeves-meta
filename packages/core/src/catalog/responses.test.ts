/**
 * Tests for the 0.21.0 additions to the response schemas: `GET /metas`
 * items' nullable `errorCode` (Decision 234) and `/preview`'s two new
 * `inputStatus` fields (Decision 259).
 *
 * @module catalog/responses.test
 */

import { describe, expect, it } from 'vitest';

import { metasItemSchema } from './responses.js';
import { previewResponseSchema } from './synthesisResponses.js';

/** A `/preview` detail body as the service sends it. */
function previewBody(inputStatus: Record<string, unknown>) {
  return {
    path: '/a/.meta',
    staleness: { seconds: null, score: 1 },
    architectWillRun: false,
    architectReason: 'not triggered',
    scope: {
      ownedFiles: 0,
      childMetas: 0,
      deltaFiles: [],
      deltaCount: 0,
      deltaFilesTruncated: false,
    },
    estimatedTokens: { architect: 0, builder: 0, critic: 0 },
    owedPhase: null,
    priorityBand: null,
    phaseState: { architect: 'fresh', builder: 'fresh', critic: 'fresh' },
    inputStatus,
    architectInvalidators: [],
  };
}

const inputStatus = {
  structureHash: 'h',
  steerChanged: false,
  architectChanged: false,
  criticChanged: false,
  crossRefsDeclChanged: false,
  crossRefContentChanged: false,
};

describe('metasItemSchema errorCode', () => {
  it.each(['EMPTY_BRIEF_REJECTED', null])('accepts %s', (errorCode) => {
    expect(metasItemSchema.parse({ errorCode })).toEqual({ errorCode });
  });

  it('refuses a non-string code', () => {
    expect(metasItemSchema.safeParse({ errorCode: 3 }).success).toBe(false);
  });
});

describe('previewResponseSchema inputStatus', () => {
  it('carries scopeEdited and childContentChanged', () => {
    const body = previewBody({
      ...inputStatus,
      scopeEdited: true,
      childContentChanged: false,
    });
    expect(previewResponseSchema.parse(body)).toEqual(body);
  });

  it.each(['scopeEdited', 'childContentChanged'])('requires %s', (key) => {
    const status: Record<string, unknown> = {
      ...inputStatus,
      scopeEdited: false,
      childContentChanged: false,
    };
    Reflect.deleteProperty(status, key);
    expect(previewResponseSchema.safeParse(previewBody(status)).success).toBe(
      false,
    );
  });
});
