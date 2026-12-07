/**
 * @module archive/readArchive.test
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { readArchiveFromDisk } from './readArchive.js';

const metaPath = join(tmpdir(), `jeeves-meta-read-${Date.now().toString()}`);
const project = (m: Record<string, unknown>) => ({ id: m._id });

afterEach(() => {
  rmSync(metaPath, { recursive: true, force: true });
});

describe('readArchiveFromDisk', () => {
  it('reads none for a limit of 0, all newest first otherwise', async () => {
    mkdirSync(join(metaPath, 'archive'), { recursive: true });
    for (const id of ['1', '2', '3'])
      writeFileSync(
        join(metaPath, 'archive', `2026-01-0${id}.json`),
        JSON.stringify({ _id: id }),
      );
    expect(await readArchiveFromDisk(metaPath, 0, project)).toEqual([]);
    expect(await readArchiveFromDisk(metaPath, undefined, project)).toEqual([
      { id: '3' },
      { id: '2' },
      { id: '1' },
    ]);
    expect(await readArchiveFromDisk(metaPath, 2, project)).toEqual([
      { id: '3' },
      { id: '2' },
    ]);
  });

  it('reads none when the meta has no archive directory', async () => {
    expect(await readArchiveFromDisk(metaPath, undefined, project)).toEqual([]);
  });
});
