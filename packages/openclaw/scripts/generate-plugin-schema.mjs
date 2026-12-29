/**
 * Writes the parts of openclaw.plugin.json that the code decides: the
 * settings, from the Zod schema, and the tools, from what the plugin
 * registers. OpenClaw offers no tool that the manifest doesn't list.
 *
 * The plugin is loaded here with no settings, as OpenClaw does at install
 * time, so a build fails when it can't start that way.
 *
 * Run via: npm run generate-schema (part of the build, after build:plugin).
 */

/* global console, process */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

import { format, resolveConfig } from 'prettier';
import { toJSONSchema } from 'zod';

import register, { pluginConfigSchema } from '../dist/index.js';

const file = fileURLToPath(new URL('../openclaw.plugin.json', import.meta.url));

const configSchema = toJSONSchema(pluginConfigSchema);
// The plugin config UI uses neither.
delete configSchema.$schema;
delete configSchema.required;

delete process.env.JEEVES_CONFIG_ROOT;
const tools = [];
register({
  config: {},
  logger: { warn: () => undefined },
  registerTool: (tool) => {
    tools.push(tool.name);
  },
});

const manifest = JSON.parse(readFileSync(file, 'utf8'));
manifest.configSchema = configSchema;
manifest.contracts.tools = tools;

// Formatted, so that a build of a clean tree changes nothing (#222).
const text = await format(JSON.stringify(manifest), {
  ...(await resolveConfig(file)),
  filepath: file,
});
writeFileSync(file, text);
console.log(
  'Generated configSchema and contracts.tools in openclaw.plugin.json',
);
