/**
 * Checks the stall-diagnosis reference shipped with the jeeves-meta skill:
 * SKILL.md points at it, the bundled scripts exist and `enqueue-runs.cjs`
 * collapses repeated enqueues into runs.
 *
 * @module stallDiagnosisSkill.test
 */

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const SKILL_DIR = 'skills/jeeves-meta';
const REFERENCE = 'references/stall-diagnosis.md';
const ENQUEUE_RUNS = `${SKILL_DIR}/scripts/enqueue-runs.cjs`;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});

function writeLog(lines: object[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'enqueue-runs-'));
  dirs.push(dir);
  const file = join(dir, 'meta.log');
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n'));
  return file;
}

const at = (iso: string) => Date.parse(`2026-01-01T${iso}Z`);

describe('stall-diagnosis reference', () => {
  it('is linked from SKILL.md and ships with its scripts', () => {
    const skill = readFileSync(`${SKILL_DIR}/SKILL.md`, 'utf-8');
    expect(skill).toContain(REFERENCE);
    for (const file of [
      REFERENCE,
      'scripts/enqueue-runs.cjs',
      'scripts/trap-scan.cjs',
    ])
      expect(existsSync(`${SKILL_DIR}/${file}`)).toBe(true);
  });

  it('marks trap-scan.cjs as temporary and tied to #253', () => {
    const reference = readFileSync(`${SKILL_DIR}/${REFERENCE}`, 'utf-8');
    expect(reference).toMatch(/\*\*temporary\.\*\*/);
    expect(reference).toContain('jeeves-meta/issues/253');
  });

  it('carries no host-specific paths', () => {
    for (const file of [
      REFERENCE,
      'scripts/enqueue-runs.cjs',
      'scripts/trap-scan.cjs',
    ])
      expect(readFileSync(`${SKILL_DIR}/${file}`, 'utf-8')).not.toMatch(
        /\b[A-Za-z]:[\\/](?!\/)/,
      );
  });
});

describe('enqueue-runs.cjs', () => {
  it('collapses repeated enqueues and keeps non-routine lines', () => {
    const file = writeLog([
      {
        time: at('10:00:00'),
        msg: 'Enqueued phase candidate',
        path: 'a',
        phase: 'architect',
      },
      {
        time: at('10:30:00'),
        msg: 'Enqueued phase candidate',
        path: 'a',
        phase: 'architect',
      },
      { time: at('10:45:00'), level: 40, msg: 'auto-seeded meta', path: 'b' },
      {
        time: at('11:00:00'),
        msg: 'Enqueued phase candidate',
        path: 'a',
        phase: 'builder',
      },
      { time: at('11:00:01'), msg: 'incoming request', req: { method: 'GET' } },
    ]);
    const out = execFileSync('node', [ENQUEUE_RUNS, file], {
      encoding: 'utf-8',
    })
      .trimEnd()
      .split('\n');
    expect(out[0]).toBe('01-01T10:00:00 .. 01-01T10:30:00 x2 a architect');
    expect(out[1]).toContain('L40 auto-seeded meta {"path":"b"}');
    expect(out[2]).toBe('01-01T11:00:00 .. 01-01T11:00:00 x1 a builder');
    expect(out).toHaveLength(3);
  });

  it('honours the from and to bounds', () => {
    const file = writeLog([
      {
        time: at('09:00:00'),
        msg: 'Enqueued phase candidate',
        path: 'old',
        phase: 'critic',
      },
      {
        time: at('10:00:00'),
        msg: 'Enqueued phase candidate',
        path: 'in',
        phase: 'critic',
      },
      {
        time: at('12:00:00'),
        msg: 'Enqueued phase candidate',
        path: 'late',
        phase: 'critic',
      },
    ]);
    const out = execFileSync(
      'node',
      [ENQUEUE_RUNS, file, '2026-01-01T09:30:00Z', '2026-01-01T11:00:00Z'],
      { encoding: 'utf-8' },
    );
    expect(out).toContain('in critic');
    expect(out).not.toContain('old');
    expect(out).not.toContain('late');
  });

  it('exits non-zero with usage when no log file is given', () => {
    expect(() =>
      execFileSync('node', [ENQUEUE_RUNS], { stdio: 'pipe' }),
    ).toThrow(/Usage/);
  });
});
