/**
 * `POST /config/apply` reaches the deprecation check: the descriptor's
 * `onConfigApply` hot-reloads the merged config, which warns once about
 * a `metaArchiveProperty` (Decision 222).
 *
 * @module descriptor.configApply.test
 */

import type { Logger } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { META_ARCHIVE_PROPERTY_DEPRECATION } from './configDeprecations.js';
import {
  clearConfigHotReloadRuntime,
  registerConfigHotReloadRuntime,
} from './configHotReload.js';
import { metaDescriptor } from './descriptor.js';
import { serviceConfigSchema } from './schema/config.js';

const base = {
  watcherUrl: 'http://127.0.0.1:1936',
  metaProperty: { _meta: 'current' },
};

afterEach(() => {
  clearConfigHotReloadRuntime();
});

describe('descriptor onConfigApply', () => {
  it('warns once when an applied config sets metaArchiveProperty', async () => {
    const warn = vi.fn();
    registerConfigHotReloadRuntime({
      config: serviceConfigSchema.parse(base),
      logger: { info: vi.fn(), warn } as unknown as Logger,
      scheduler: null,
    });
    const merged = { ...base, metaArchiveProperty: { _meta: 'archive' } };
    await metaDescriptor.onConfigApply?.(merged);
    await metaDescriptor.onConfigApply?.(merged);
    expect(
      warn.mock.calls.filter((c) => c[1] === META_ARCHIVE_PROPERTY_DEPRECATION),
    ).toHaveLength(1);
  });
});
