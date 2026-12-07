/**
 * The hot-reload runtime warns about a deprecated `metaArchiveProperty`
 * once per process: at start-up, or at the first reload or config apply
 * that sets it (Decision 222).
 *
 * @module configHotReload.deprecation.test
 */

import type { Logger } from 'pino';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { META_ARCHIVE_PROPERTY_DEPRECATION } from './configDeprecations.js';
import {
  applyHotReloadedConfig,
  clearConfigHotReloadRuntime,
  registerConfigHotReloadRuntime,
} from './configHotReload.js';
import { serviceConfigSchema } from './schema/config.js';

const base = {
  watcherUrl: 'http://127.0.0.1:1936',
  metaProperty: { _meta: 'current' },
};
const legacy = { ...base, metaArchiveProperty: { _meta: 'archive' } };

/** Register a runtime over `raw` and return its logger's warn mock. */
function register(raw: object): ReturnType<typeof vi.fn> {
  const warn = vi.fn();
  const logger = { info: vi.fn(), warn } as unknown as Logger;
  registerConfigHotReloadRuntime({
    config: serviceConfigSchema.parse(raw),
    logger,
    scheduler: null,
  });
  return warn;
}

/** The deprecation warnings among `warn`'s calls. */
const deprecations = (warn: ReturnType<typeof vi.fn>) =>
  warn.mock.calls.filter((c) => c[1] === META_ARCHIVE_PROPERTY_DEPRECATION);

afterEach(() => {
  clearConfigHotReloadRuntime();
});

describe('metaArchiveProperty deprecation warning', () => {
  it('warns at start-up, and not again on reloads that keep it', () => {
    const warn = register(legacy);
    expect(deprecations(warn)).toHaveLength(1);
    applyHotReloadedConfig(serviceConfigSchema.parse(legacy));
    expect(deprecations(warn)).toHaveLength(1);
  });

  it('warns at the first reload that sets it when start-up did not', () => {
    const warn = register(base);
    expect(deprecations(warn)).toHaveLength(0);
    applyHotReloadedConfig(serviceConfigSchema.parse(legacy));
    applyHotReloadedConfig(serviceConfigSchema.parse(legacy));
    expect(deprecations(warn)).toHaveLength(1);
  });
});
