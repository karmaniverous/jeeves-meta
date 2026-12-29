/**
 * A watcher that walks the files of one directory on disk, matching globs
 * as the real one does and promising no order. Test-only.
 *
 * @module test/diskWatcher
 */

import { readdirSync } from 'node:fs';
import { join, posix } from 'node:path';

import { vi } from 'vitest';

import type { WatcherClient } from '../interfaces/index.js';
import { normalizePath } from '../normalizePath.js';

/** `matchesGlob` skips dot names such as `.meta`; the real watcher doesn't. */
const undot = (path: string) => path.replaceAll('/.', '/');

/**
 * Create the watcher.
 *
 * @param root - The directory it knows.
 * @returns The watcher; it lists the files backwards on every other walk.
 */
export function makeDiskWatcher(root: string): WatcherClient {
  let walks = 0;
  return {
    walk: (globs) => {
      const files = readdirSync(root, { withFileTypes: true, recursive: true })
        .filter((e) => e.isFile())
        .map((e) => normalizePath(join(e.parentPath, e.name)))
        .filter((file) =>
          globs.some((g) => posix.matchesGlob(undot(file), undot(g))),
        )
        .sort();
      return Promise.resolve(walks++ % 2 ? files.reverse() : files);
    },
    registerRules: vi.fn<WatcherClient['registerRules']>(),
  };
}
