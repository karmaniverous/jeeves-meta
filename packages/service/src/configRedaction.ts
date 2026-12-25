/**
 * The service config's secret settings, listed once: `GET /config`,
 * `POST /config/apply` and the log all redact them with jeeves'
 * `redactConfig`. Pure.
 *
 * @module configRedaction
 */

import type { RedactConfigOptions } from '@karmaniverous/jeeves';

/** The settings that hold secrets, by config path. */
export const CONFIG_REDACTION = {
  paths: ['gatewayApiKey', 'serverKey'],
} as const satisfies RedactConfigOptions;
