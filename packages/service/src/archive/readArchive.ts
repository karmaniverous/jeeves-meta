/**
 * Read a meta's archive snapshots from disk for `GET /metas/:path`, newest
 * first, each through the caller's projection. Reads files; never asks the
 * watcher, which no longer tags archives (#233, Decision 267).
 *
 * @module archive/readArchive
 */

import { readFile } from 'node:fs/promises';

import { listArchiveFiles } from '../archive/index.js';

/**
 * Read archive history from disk.
 *
 * @param metaPath - Absolute path to the .meta/ directory.
 * @param limit - Max entries to return (newest first). Undefined = all.
 * @param projectMeta - Field projection function.
 * @returns Array of projected archive entries, newest first.
 */
export async function readArchiveFromDisk(
  metaPath: string,
  limit: number | undefined,
  projectMeta: (m: Record<string, unknown>) => Record<string, unknown>,
): Promise<Array<Record<string, unknown>>> {
  if (limit === 0) return [];

  const archiveFiles = listArchiveFiles(metaPath);
  const selected = (
    limit ? archiveFiles.slice(-limit) : archiveFiles
  ).reverse();
  return Promise.all(
    selected.map(async (archiveFile) => {
      const raw = await readFile(archiveFile, 'utf8');
      return projectMeta(JSON.parse(raw) as Record<string, unknown>);
    }),
  );
}
