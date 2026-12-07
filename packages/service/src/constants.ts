/**
 * Shared constants for the jeeves-meta service package.
 *
 * @module constants
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { META_COMPONENT } from '@karmaniverous/jeeves-meta-core';
import { packageDirectorySync } from 'package-directory';

/** Default HTTP port for the jeeves-meta service. */
export const DEFAULT_PORT = META_COMPONENT.defaultPort;

/** Default port as a string (for Commander CLI defaults). */
export const DEFAULT_PORT_STR = String(DEFAULT_PORT);

/** The HTTP server's request timeout (ms). */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * How long a path-less `/preview` or `POST /synthesize` lets the selection
 * function's Tier 2 pass run before it takes the Tier 1 answer, leaving
 * the rest of the request timeout for the reply (Decisions 259, 275(a)).
 */
export const SELECTION_BUDGET_MS = 20_000;

/** Service name identifier. */
export const SERVICE_NAME = 'jeeves-meta';

/** Service version, read from package.json at startup. */
export const SERVICE_VERSION: string = (() => {
  try {
    const dir = dirname(fileURLToPath(import.meta.url));
    const root = packageDirectorySync({ cwd: dir });
    if (root) {
      const pkg = JSON.parse(
        readFileSync(resolve(root, 'package.json'), 'utf8'),
      ) as { version?: string };
      if (pkg.version) return pkg.version;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
})();
