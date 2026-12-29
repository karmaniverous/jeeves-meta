/**
 * Load and resolve jeeves-meta service config.
 *
 * Supports environment-variable substitution (dollar-brace pattern).
 *
 * @module configLoader
 */

import { readFileSync } from 'node:fs';

import { jsonFault } from './configRedaction.js';
import { type ServiceConfig, serviceConfigSchema } from './schema/config.js';

/**
 * Deep-walk a value, replacing `\${VAR\}` patterns with process.env values.
 *
 * @param value - Arbitrary JSON-compatible value.
 * @returns Value with env-var placeholders resolved.
 */
function substituteEnvVars(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/\$\{([^}]+)\}/g, (_match, name: string) => {
      const envVal = process.env[name];
      if (envVal === undefined) {
        throw new Error(`Environment variable ${name} is not set`);
      }
      return envVal;
    });
  }

  if (Array.isArray(value)) {
    return value.map(substituteEnvVars);
  }

  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = substituteEnvVars(val);
    }
    return result;
  }

  return value;
}

/**
 * Parse the config file, never quoting its text in the error.
 *
 * @param text - The file's text.
 * @param configPath - The file's path, for the message.
 * @returns The parsed value.
 * @throws If the text is not valid JSON.
 */
function parseConfigJson(text: string, configPath: string): unknown {
  let fault: string;
  try {
    return JSON.parse(text);
  } catch (err) {
    fault = jsonFault(err as SyntaxError);
  }
  throw new Error(`Config file ${configPath} is ${fault}`);
}

/**
 * Load service config from a JSON file.
 *
 * Substitutes environment-variable placeholders throughout.
 *
 * @param configPath - Path to config JSON file.
 * @returns Validated ServiceConfig.
 */
export function loadServiceConfig(configPath: string): ServiceConfig {
  const rawText = readFileSync(configPath, 'utf8');
  const raw = substituteEnvVars(parseConfigJson(rawText, configPath));

  return serviceConfigSchema.parse(raw);
}
