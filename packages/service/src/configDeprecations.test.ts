/**
 * @module configDeprecations.test
 */

import { describe, expect, it, vi } from 'vitest';

import {
  createDeprecationWarner,
  META_ARCHIVE_PROPERTY_DEPRECATION,
} from './configDeprecations.js';

describe('createDeprecationWarner', () => {
  it('warns once when a config sets metaArchiveProperty (Decision 222)', () => {
    const logger = { warn: vi.fn() };
    const warn = createDeprecationWarner(logger);
    warn({ metaArchiveProperty: { domains: ['meta-archive'] } });
    warn({ metaArchiveProperty: {} });
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      { key: 'metaArchiveProperty' },
      META_ARCHIVE_PROPERTY_DEPRECATION,
    );
  });

  it('stays silent while no config sets it, then warns on a reload that does', () => {
    const logger = { warn: vi.fn() };
    const warn = createDeprecationWarner(logger);
    warn({});
    warn({ metaArchiveProperty: undefined });
    expect(logger.warn).not.toHaveBeenCalled();
    warn({ metaArchiveProperty: {} });
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
