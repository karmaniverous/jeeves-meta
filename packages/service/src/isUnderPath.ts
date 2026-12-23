/**
 * Whether a path is a given directory or lies below it, compared by whole
 * folder names. Pure; reads no files.
 *
 * @module isUnderPath
 */

import { normalizePath } from './normalizePath.js';

/**
 * Whether `path` is `directory` or lies below it. `/a/b` holds `/a/b/c` but
 * not `/a/bc`. Case matters; backslashes and trailing slashes in
 * `directory` don't.
 *
 * @param path - A normalized path (forward slashes).
 * @param directory - The directory's full path.
 * @returns True when `path` is in the directory's tree.
 */
export function isUnderPath(path: string, directory: string): boolean {
  const root = normalizePath(directory).replace(/\/+$/, '');
  return path === root || path.startsWith(`${root}/`);
}
