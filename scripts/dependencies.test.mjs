/**
 * Checks the workspace's jeeves dependency (#256), run with `node --test`:
 * the lockfile gives the four packages a single `@karmaniverous/jeeves`
 * copy (spec Decisions 223, 279, 286). The watcher packages may nest their
 * own: they can be a jeeves minor behind.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { URL } from 'node:url';

import semver from 'semver';

const JEEVES = '@karmaniverous/jeeves';
/** A jeeves copy nested under a jeeves-watcher package. */
const WATCHER_COPY =
  /node_modules\/@karmaniverous\/jeeves-watcher-(?:core|sdk)\/node_modules\/@karmaniverous\/jeeves$/u;

/** Read a JSON file relative to the repository root. */
const readJson = (file) =>
  JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

const range = readJson('packages/core/package.json').dependencies[JEEVES];
const lock = readJson('package-lock.json');

describe('jeeves dependencies', () => {
  it('the lockfile gives all four packages one jeeves copy, inside the declared range', () => {
    const copies = Object.entries(lock.packages).filter(([key]) =>
      key.endsWith(`node_modules/${JEEVES}`),
    );
    const shared = copies.filter(([key]) => !WATCHER_COPY.test(key));
    assert.deepEqual(
      shared.map(([key]) => key),
      [`node_modules/${JEEVES}`],
    );
    assert.ok(semver.satisfies(shared[0][1].version, range));
  });
});
