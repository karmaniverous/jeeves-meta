/**
 * @module endpoints.test
 * The deprecated endpoint list (Decision 183): still working, and held
 * equal to `META_CATALOG`. Accessed through namespace casts because direct
 * references fail `no-deprecated`.
 */

import { describe, expect, it } from 'vitest';

import { META_CATALOG } from './catalog.js';
import * as endpoints from './endpoints.js';

interface LegacyEndpoint {
  name: string;
  method: string;
  path: string;
  description: string;
}

interface Legacy {
  META_ENDPOINTS: readonly LegacyEndpoint[];
  getEndpoint: (name: string) => LegacyEndpoint;
}

const legacy = endpoints as unknown as Legacy;

describe('META_ENDPOINTS (deprecated)', () => {
  it('mirrors the catalog by name, method, path and description', () => {
    expect(legacy.META_ENDPOINTS).toEqual(
      META_CATALOG.entries.map(({ name, method, path, description }) => ({
        name,
        method,
        path,
        description,
      })),
    );
  });

  it('getEndpoint finds an entry by name and refuses an unknown one', () => {
    expect(legacy.getEndpoint('metaDetail').path).toBe('/metas/:path');
    expect(() => legacy.getEndpoint('nope')).toThrow('Unknown endpoint: nope');
  });
});
