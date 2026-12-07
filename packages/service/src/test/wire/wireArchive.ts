/**
 * @module test/wire/wireArchive
 * The wire baseline's archive fixture (0.21.0 Dev Plan task 27; Decisions
 * 267, 297): archive snapshots written under an owner's `.meta/archive/`
 * beside the bookkeeping fields a 0.21 meta carries, and the stub
 * watcher's `scan`, which answers as a watcher running 0.19.0's
 * `meta-archive` rule would. Reads and writes temp files; no network.
 *
 * The harness must stay portable to tag `service/0.19.0`
 * (`scripts/capture-wire.ts` copies it there): it may only import
 * service modules that already exist at that tag.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import type {
  WatcherScanRequest,
  WatcherScanResult,
} from '../../interfaces/index.js';

/** `_inputs` and `_emptyBrief` as a 0.21 meta may carry them. */
const BOOKKEEPING = {
  _inputs: {
    architect: {
      steer: 'steer-hash',
      crossRefs: 'crossrefs-hash',
      attemptedAt: '2020-01-02T00:00:00.000Z',
      childContent: {},
      crossRefContent: {},
    },
  },
  _emptyBrief: { attempts: 1, outputChars: 0, tokens: 12 },
};

/** Archive snapshots, oldest first: file name and `_archivedAt`. */
const SNAPSHOTS = [
  ['2020-01-01T00-00-00-000Z.json', '2020-01-01T00:00:00.000Z', 'first'],
  ['2020-01-02T00-00-00-000Z.json', '2020-01-02T00:00:00.000Z', 'second'],
] as const;

/**
 * Add the bookkeeping fields to an owner's `meta.json` and write its
 * archive snapshots. The snapshots carry `_inputs` too (the 0.21 writer
 * leaves it out, Decision 273(f)), so the replay shows the API hides it
 * from any snapshot that has one.
 *
 * @param dir - The fixture root.
 * @param owner - The owner directory, relative to `dir`.
 */
export function addArchive(dir: string, owner: string): void {
  const metaDir = join(dir, owner, '.meta');
  const metaFile = join(metaDir, 'meta.json');
  const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as Record<
    string,
    unknown
  >;
  writeFileSync(
    metaFile,
    JSON.stringify({ ...meta, ...BOOKKEEPING }, null, 2) + '\n',
  );
  mkdirSync(join(metaDir, 'archive'), { recursive: true });
  for (const [file, archivedAt, content] of SNAPSHOTS) {
    const snapshot = {
      _id: meta._id,
      _generatedAt: archivedAt,
      _content: `${content} synthesis`,
      _inputs: BOOKKEEPING._inputs,
      _archived: true,
      _archivedAt: archivedAt,
    };
    writeFileSync(
      join(metaDir, 'archive', file),
      JSON.stringify(snapshot, null, 2) + '\n',
    );
  }
}

/** One clause of a scan filter's `must` list. */
interface Clause {
  key: string;
  match: { text?: string; value?: unknown };
}

/**
 * Answer a scan as a watcher with 0.19.0's `meta-archive` rule: one point
 * per snapshot file under the filter's `file_path` text, its payload the
 * rule's keys (`meta_id`, `archived`, `archived_at`, and each `match.value`
 * clause the filter carries, which the rule set from `metaArchiveProperty`)
 * plus the indexing fields 0.19.0 strips.
 *
 * @param request - The scan request.
 * @returns The points, in one page.
 */
export function scanArchive(request: WatcherScanRequest): WatcherScanResult {
  const must = (request.filter.must ?? []) as Clause[];
  const archiveDir = must.find((c) => c.key === 'file_path')?.match.text;
  if (archiveDir === undefined || !existsSync(archiveDir)) {
    return { points: [], cursor: null };
  }
  const tags = Object.fromEntries(
    must
      .filter((c) => c.key !== 'file_path')
      .map((c) => [c.key, c.match.value]),
  );
  const points = readdirSync(archiveDir)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => {
      const json = JSON.parse(
        readFileSync(join(archiveDir, name), 'utf8'),
      ) as Record<string, unknown>;
      return {
        payload: {
          file_path: `${archiveDir}/${name}`,
          chunk_index: 0,
          total_chunks: 1,
          chunk_text: json._content,
          content_hash: name,
          matched_rules: ['meta-archive'],
          ...tags,
          meta_id: json._id,
          archived: true,
          archived_at: json._archivedAt,
        },
      };
    });
  return { points, cursor: null };
}
