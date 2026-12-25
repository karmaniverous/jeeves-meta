/**
 * The service config's secret settings, listed once: `GET /config`,
 * `POST /config/apply` and the log all redact them with jeeves'
 * `redactConfig`. Also says what is wrong with a config file that isn't
 * JSON without quoting it. Pure.
 *
 * @module configRedaction
 */

import type { RedactConfigOptions } from '@karmaniverous/jeeves';

/** The settings that hold secrets, by config path. */
export const CONFIG_REDACTION = {
  paths: ['gatewayApiKey', 'serverKey'],
} as const satisfies RedactConfigOptions;

/**
 * What is wrong with a config file that isn't JSON. `JSON.parse`'s own
 * message quotes the text around the fault, which may be a secret, so only
 * the position is passed on.
 *
 * @param err - What `JSON.parse` threw.
 * @returns `not valid JSON`, with the position when the parser gives one.
 */
export function jsonFault(err: SyntaxError): string {
  const at = /at position \d+/.exec(err.message)?.[0];
  return `not valid JSON${at ? ` (${at})` : ''}`;
}
