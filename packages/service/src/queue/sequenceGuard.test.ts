/**
 * Tests for the sequence guard (0.21.0 Dev Plan task 37; Decision 242).
 *
 * @module queue/sequenceGuard.test
 */

import { describe, expect, it } from 'vitest';

import { normQueuePath, SequenceGuard } from './sequenceGuard.js';

describe('SequenceGuard', () => {
  it('holds a path once, by owner path', () => {
    const guard = new SequenceGuard();
    expect(guard.enter('/a/.meta')).toBe(true);
    expect(guard.enter('/a')).toBe(false);
    expect(guard.has('/a')).toBe(true);
    expect(guard.has('/a/.meta')).toBe(true);
    expect(guard.has('/b')).toBe(false);
    expect(guard.size).toBe(1);
    guard.leave('/a');
    expect(guard.has('/a/.meta')).toBe(false);
    expect(guard.size).toBe(0);
  });

  it('normalizes a trailing .meta segment only', () => {
    expect(normQueuePath('/a/.meta')).toBe('/a');
    expect(normQueuePath('C:\\a\\.meta')).toBe('C:/a');
    expect(normQueuePath('/a/b')).toBe('/a/b');
  });

  it('matches a Windows path whatever its slashes', () => {
    // The runner enters the discovered (forward-slash) path; on Windows
    // POST /synthesize checks the one resolveMetaDir joined with '\\'.
    const guard = new SequenceGuard();
    guard.enter('C:/x/a/.meta');
    expect(guard.has('C:\\x\\a\\.meta')).toBe(true);
    expect(guard.has('C:/x/a\\.meta')).toBe(true);
    expect(guard.enter('C:\\x\\a')).toBe(false);
    guard.leave('C:\\x\\a\\.meta');
    expect(guard.size).toBe(0);
  });
});
