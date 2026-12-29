/**
 * Writes meta-core's `openapi.json` from `META_CATALOG`, with the version in
 * `package.json`. The build runs it first, so what ships always matches the
 * catalog; commit what it changes.
 *
 * @module scripts/write-openapi
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { writeOpenApiDocument } from '@karmaniverous/jeeves/openapi';
import { z } from 'zod';

import { META_CATALOG } from '../src/catalog.js';

const root = new URL('../', import.meta.url);
const file = fileURLToPath(new URL('openapi.json', root));
const { version } = z
  .object({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL('package.json', root), 'utf8')));

writeOpenApiDocument(
  META_CATALOG,
  {
    title: 'jeeves-meta',
    version,
    description:
      'HTTP API of the jeeves-meta service: the routes in its endpoint catalog (META_CATALOG). The API has no authentication: restrict the bind address or firewall the port.',
  },
  file,
);
console.log(`Wrote ${file}`);
