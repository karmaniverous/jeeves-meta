/**
 * @module isUnderPath.test
 */

import { describe, expect, it } from 'vitest';

import { isUnderPath } from './isUnderPath.js';

describe('isUnderPath', () => {
  it.each([
    ['the directory itself', '/a/b', '/a/b', true],
    ['a path below it', '/a/b/c/.meta', '/a/b', true],
    ['a trailing slash', '/a/b/.meta', '/a/b/', true],
    ['several trailing slashes', '/a/b/.meta', '/a/b//', true],
    ['backslashes', 'j:/a/b/.meta', 'j:\\a\\b\\', true],
    ['the root', '/a/.meta', '/', true],
    ['a drive', 'j:/a/.meta', 'j:/', true],
    ['a sibling whose name starts the same', '/a/bc/.meta', '/a/b', false],
    ['the text further along the path', '/x/a/b/.meta', '/a/b', false],
    ['a path that is not a full one', '/a/github/.meta', 'github/', false],
    ['another drive case', 'j:/a/.meta', 'J:/a', false],
    ['another case', '/A/b/.meta', '/a/b', false],
  ])('%s', (_name, path, directory, expected) => {
    expect(isUnderPath(path, directory)).toBe(expected);
  });
});
