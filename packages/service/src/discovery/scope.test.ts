/**
 * Tests for the files in a meta's scope, with paths as the watcher sends
 * them on Windows and with characters a glob would read as a pattern.
 *
 * @module discovery/scope.test
 */

import { posix } from 'node:path';

import { expect, it } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { makeTestWatcher } from '../routes/__testUtils.js';
import { getScopeFiles } from './scope.js';
import type { MetaNode } from './types.js';

/** A meta without children that owns a directory. */
const nodeOf = (ownerPath: string): MetaNode => ({
  metaPath: `${ownerPath}/.meta`,
  ownerPath,
  treeDepth: 0,
  children: [],
  parent: null,
});

it(
  'finds files that the watcher names with backslashes (#77)',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'On Windows every folder counts as empty, so its meta is marked done and never built.',
    },
  },
  async () => {
    const watcher = makeTestWatcher(['j:\\domains\\email\\data.json']);
    const { scopeFiles } = await getScopeFiles(
      nodeOf('j:/domains/email'),
      watcher,
    );
    expect(scopeFiles).toEqual(['j:/domains/email/data.json']);
  },
);

it(
  'finds the files of a folder with brackets in its name (#77)',
  {
    meta: {
      harm: 'silent-failure',
      catches:
        'A folder with brackets in its name counts as empty, so its meta is marked done and never built.',
    },
  },
  async () => {
    const file = '/domains/[draft] (2)/data.json';
    const watcher: WatcherClient = {
      ...makeTestWatcher(),
      walk: (globs) =>
        Promise.resolve(
          [file].filter((f) => globs.some((g) => posix.matchesGlob(f, g))),
        ),
    };
    const { scopeFiles } = await getScopeFiles(
      nodeOf('/domains/[draft] (2)'),
      watcher,
    );
    expect(scopeFiles).toEqual([file]);
  },
);
