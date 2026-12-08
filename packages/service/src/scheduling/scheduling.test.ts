import { describe, expect, it } from 'vitest';

import type { MetaNode } from '../discovery/index.js';
import type { MetaJson } from '../schema/index.js';
import { computeEffectiveStaleness } from './weightedFormula.js';

function makeNode(depth: number): MetaNode {
  return {
    metaPath: '/test/.meta',
    ownerPath: '/test',
    treeDepth: depth,
    children: [],
    parent: null,
  };
}

function makeMeta(overrides: Partial<MetaJson> = {}): MetaJson {
  return {
    _id: '550e8400-e29b-41d4-a716-446655440000',
    ...overrides,
  };
}

describe('computeEffectiveStaleness', () => {
  it('applies depth weighting correctly', () => {
    const candidates = [
      { node: makeNode(0), meta: makeMeta(), actualStaleness: 3600 },
      { node: makeNode(1), meta: makeMeta(), actualStaleness: 3600 },
      { node: makeNode(2), meta: makeMeta(), actualStaleness: 3600 },
    ];

    const result = computeEffectiveStaleness(candidates, 1);

    // depth 0 (normalized 0): 3600 * (0+1)^1 = 3600
    expect(result[0].effectiveStaleness).toBe(3600);
    // depth 1 (normalized 1): 3600 * (1+1)^1 = 7200
    expect(result[1].effectiveStaleness).toBe(7200);
    // depth 2 (normalized 2): 3600 * (2+1)^1 = 10800
    expect(result[2].effectiveStaleness).toBe(10800);
  });

  it('ignores depth when depthWeight is 0', () => {
    const candidates = [
      { node: makeNode(0), meta: makeMeta(), actualStaleness: 3600 },
      { node: makeNode(2), meta: makeMeta(), actualStaleness: 3600 },
    ];

    const result = computeEffectiveStaleness(candidates, 0);

    // (anything)^0 = 1, so all get same effective staleness
    expect(result[0].effectiveStaleness).toBe(3600);
    expect(result[1].effectiveStaleness).toBe(3600);
  });

  it('uses _depth override instead of treeDepth', () => {
    const candidates = [
      {
        node: makeNode(0),
        meta: makeMeta({ _depth: 5 }),
        actualStaleness: 3600,
      },
      { node: makeNode(2), meta: makeMeta(), actualStaleness: 3600 },
    ];

    const result = computeEffectiveStaleness(candidates, 1);

    // _depth 5 normalized to (5-2)=3: 3600 * (3+1)^1 = 14400
    expect(result[0].effectiveStaleness).toBe(14400);
    // treeDepth 2 normalized to (2-2)=0: 3600 * (0+1)^1 = 3600
    expect(result[1].effectiveStaleness).toBe(3600);
  });

  it('normalizes negative _depth values', () => {
    const candidates = [
      {
        node: makeNode(0),
        meta: makeMeta({ _depth: -2 }),
        actualStaleness: 3600,
      },
      { node: makeNode(1), meta: makeMeta(), actualStaleness: 3600 },
    ];

    const result = computeEffectiveStaleness(candidates, 1);

    // min depth is -2, so normalized: -2 - (-2) = 0, 1 - (-2) = 3
    expect(result[0].effectiveStaleness).toBe(3600); // (0+1)^1 * 3600
    expect(result[1].effectiveStaleness).toBe(14400); // (3+1)^1 * 3600
  });

  it('applies _emphasis as multiplier on depthWeight', () => {
    const candidates = [
      {
        node: makeNode(0),
        meta: makeMeta({ _emphasis: 0.5 }),
        actualStaleness: 3600,
      },
      {
        node: makeNode(2),
        meta: makeMeta({ _emphasis: 0.5 }),
        actualStaleness: 3600,
      },
      {
        node: makeNode(2),
        meta: makeMeta(),
        actualStaleness: 3600,
      },
    ];

    const result = computeEffectiveStaleness(candidates, 1);

    // depth 0 (norm 0), emph 0.5: 3600 * (0+1)^(1*0.5) = 3600 * 1 = 3600
    expect(result[0].effectiveStaleness).toBe(3600);
    // depth 2 (norm 2), emph 0.5: 3600 * (2+1)^(1*0.5) = 3600 * sqrt(3)
    expect(result[1].effectiveStaleness).toBeCloseTo(3600 * Math.sqrt(3), 5);
    // depth 2 (norm 2), emph 1: 3600 * (2+1)^(1*1) = 10800
    expect(result[2].effectiveStaleness).toBe(10800);
  });

  it('returns empty array for empty input', () => {
    expect(computeEffectiveStaleness([], 1)).toEqual([]);
  });
});
