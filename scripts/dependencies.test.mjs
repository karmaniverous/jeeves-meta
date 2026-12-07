/**
 * Tests for the workspace's jeeves dependencies (#256), run with
 * `node --test`. All four packages declare `@karmaniverous/jeeves` with one
 * caret range on its minor, the service takes a jeeves-watcher-sdk from
 * 0.4.3, the first that depends on jeeves 0.13, and the lockfile installs a
 * single jeeves copy (spec Decisions 223, 286).
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { URL } from 'node:url';

import semver from 'semver';

const JEEVES = '@karmaniverous/jeeves';
const WATCHER_SDK = '@karmaniverous/jeeves-watcher-sdk';
const PACKAGES = ['core', 'sdk', 'service', 'openclaw'];

/** Read a JSON file relative to the repository root. */
const readJson = (file) =>
  JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

const manifests = Object.fromEntries(
  PACKAGES.map((dir) => [dir, readJson(`packages/${dir}/package.json`)]),
);
const lock = readJson('package-lock.json');

describe('jeeves dependencies', () => {
  const range = manifests.core.dependencies[JEEVES];

  it('core declares jeeves with a caret range on its minor', () => {
    assert.match(range, /^\^0\.\d+\.\d+$/u);
  });

  for (const dir of PACKAGES.filter((d) => d !== 'core')) {
    it(`${dir} declares the same jeeves range as core`, () => {
      assert.equal(manifests[dir].dependencies[JEEVES], range);
    });
  }

  it('the service takes jeeves-watcher-sdk 0.4.3 or later, by caret', () => {
    const sdkRange = manifests.service.dependencies[WATCHER_SDK];
    assert.match(sdkRange, /^\^\d+\.\d+\.\d+$/u);
    assert.ok(
      semver.gte(semver.minVersion(sdkRange), '0.4.3'),
      `${WATCHER_SDK} ${sdkRange} admits versions that depend on jeeves 0.11`,
    );
  });

  it('the lockfile installs one jeeves copy, inside the declared range', () => {
    const copies = Object.entries(lock.packages).filter(([key]) =>
      key.endsWith(`node_modules/${JEEVES}`),
    );
    assert.deepEqual(
      copies.map(([key]) => key),
      [`node_modules/${JEEVES}`],
    );
    assert.ok(semver.satisfies(copies[0][1].version, range));
  });
});
