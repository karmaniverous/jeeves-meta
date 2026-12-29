/**
 * A service config with the schema's defaults, for tests. Test-only.
 *
 * @module test/testConfig
 */

import { type ServiceConfig, serviceConfigSchema } from '../schema/config.js';

/**
 * Create the config.
 *
 * @param overrides - Settings that differ from the defaults.
 * @returns The parsed config.
 */
export const makeTestConfig = (
  overrides: Partial<ServiceConfig> = {},
): ServiceConfig =>
  serviceConfigSchema.parse({
    watcherUrl: 'http://127.0.0.1:1',
    gatewayUrl: 'http://127.0.0.1:1',
    metaProperty: { _meta: 'current' },
    ...overrides,
  });
