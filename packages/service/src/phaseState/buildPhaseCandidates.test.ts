/**
 * Tests for `buildPhaseCandidates`: each entry resolved by the owed-phase
 * rule.
 *
 * @module phaseState/buildPhaseCandidates.test
 */

import { describe, expect, it } from 'vitest';

import type { MetaEntry } from '../discovery/listMetas.js';
import type { MetaJson } from '../schema/meta.js';
import { makeNode } from './phaseScheduler.fixtures.js';
import { buildPhaseCandidates } from './phaseScheduler.js';

describe('buildPhaseCandidates', () => {
  function makeEntry(
    metaPath: string,
    meta: MetaJson,
    opts: {
      locked?: boolean;
      disabled?: boolean;
      stalenessSeconds?: number;
      treeDepth?: number;
    } = {},
  ): MetaEntry {
    return {
      path: metaPath,
      depth: opts.treeDepth ?? 0,
      emphasis: 1,
      stalenessSeconds: opts.stalenessSeconds ?? 3600,
      lastSynthesized: null,
      hasError: false,
      locked: opts.locked ?? false,
      disabled: opts.disabled ?? false,
      architectTokens: null,
      builderTokens: null,
      criticTokens: null,
      children: 0,
      node: makeNode(metaPath, opts.treeDepth ?? 0),
      meta,
    };
  }

  it('derives phase state from meta fields', () => {
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {}), // never-synthesized → architect pending
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].phaseState.architect).toBe('pending');
    expect(candidates[0].phaseState.builder).toBe('stale');
  });

  it('auto-retries failed phases', () => {
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _builder: 'cached brief',
        _phaseState: {
          architect: 'fresh',
          builder: 'failed',
          critic: 'stale',
        },
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    expect(candidates[0].phaseState.builder).toBe('pending');
  });

  it('Tier 1 cheap invalidation: forces architect pending when no _builder', () => {
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _content: 'old content',
        _feedback: 'ok',
        _phaseState: {
          architect: 'fresh',
          builder: 'fresh',
          critic: 'fresh',
        },
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    // No _builder → needs architect, was fresh → forced to pending
    expect(candidates[0].phaseState.architect).toBe('pending');
    expect(candidates[0].phaseState.builder).toBe('stale');
    expect(candidates[0].phaseState.critic).toBe('stale');
  });

  it('Tier 1 cheap invalidation: forces architect pending when synthesisCount >= architectEvery', () => {
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _builder: 'brief',
        _content: 'content',
        _feedback: 'ok',
        _synthesisCount: 10,
        _phaseState: {
          architect: 'fresh',
          builder: 'fresh',
          critic: 'fresh',
        },
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    expect(candidates[0].phaseState.architect).toBe('pending');
    expect(candidates[0].phaseState.builder).toBe('stale');
  });

  it('Tier 1 cheap invalidation: no-op when only architect is fresh (partially-fresh guard)', () => {
    // Bug #183: Tier 1 must check ALL phases are fresh, not just architect.
    // When builder is pending (in-progress cycle), Tier 1 must not override.
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _synthesisCount: 10,
        _builder: 'cached brief',
        _phaseState: {
          architect: 'fresh',
          builder: 'pending',
          critic: 'stale',
        },
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    // Architect should remain fresh — Tier 1 must not override mid-cycle
    expect(candidates[0].phaseState.architect).toBe('fresh');
    expect(candidates[0].phaseState.builder).toBe('pending');
  });

  it('Tier 1 cheap invalidation: no-op when architect already non-fresh', () => {
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _content: 'old content',
        _phaseState: {
          architect: 'pending',
          builder: 'stale',
          critic: 'stale',
        },
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    // Already pending — shouldn't change
    expect(candidates[0].phaseState.architect).toBe('pending');
  });

  it('Tier 1 cheap invalidation: skipped when no persisted _phaseState', () => {
    // Meta without _phaseState goes through derivePhaseState only (no Tier 1 check)
    const entries: MetaEntry[] = [
      makeEntry('a/.meta', {
        _builder: 'brief',
        _content: 'content',
        _feedback: 'ok',
      }),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    // Derived as fully fresh (has builder, content, feedback)
    expect(candidates[0].phaseState.architect).toBe('fresh');
  });

  it('maps staleness, locked, and disabled from entry', () => {
    const entries: MetaEntry[] = [
      makeEntry(
        'a/.meta',
        { _builder: 'b', _content: 'c', _feedback: 'f' },
        { locked: true, disabled: true, stalenessSeconds: 9999 },
      ),
    ];
    const candidates = buildPhaseCandidates(entries, 10);
    expect(candidates[0].locked).toBe(true);
    expect(candidates[0].disabled).toBe(true);
    expect(candidates[0].actualStaleness).toBe(9999);
  });
});
