/**
 * @module toolSnapshot.test
 * The registered tools against plugin 0.16.0 (spec 4.4.7): the same tool
 * names, and each tool's description and input schema unchanged, so agents
 * see the same tools. `tools-0.16.0.json` was captured from the published
 * `@karmaniverous/jeeves-meta-openclaw@0.16.0` with the same fake API.
 * The standard tools come from jeeves' `createPluginToolset`; their input
 * schemas changed with jeeves 0.11.0 (T2), as listed in `JEEVES_0_11`.
 * `meta_list` gains the `errorCode` filter on purpose in 0.18.0 (Decision
 * 234), and its `pathPrefix` now says that it takes a full path, as
 * `metaListNow` applies to the 0.16.0 schema.
 */

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import register from './index.js';

interface ToolShape {
  name: string;
  description: string;
  parameters: unknown;
}

const before = JSON.parse(
  readFileSync(new URL('./tools-0.16.0.json', import.meta.url), 'utf8'),
) as ToolShape[];

/** Every tool the plugin registers, as name, description and schema. */
function registered(): ToolShape[] {
  const tools: ToolShape[] = [];
  const noop = () => undefined;
  register({
    config: {},
    pluginConfig: {},
    logger: { info: noop, warn: noop, error: noop, debug: noop },
    registerTool: (tool: ToolShape) => {
      tools.push({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      });
    },
    resolvePath: (p: string) => p,
  } as never);
  return tools.sort((a, b) => a.name.localeCompare(b.name));
}

const now = registered();

/** Standard-tool input schemas as jeeves 0.11.0 emits them. */
const JEEVES_0_11: Readonly<Record<string, unknown>> = {
  meta_status: { type: 'object', properties: {}, additionalProperties: false },
  meta_config: {
    type: 'object',
    properties: {
      path: { type: 'string', description: 'JSONPath expression (optional)' },
    },
    additionalProperties: false,
  },
  meta_config_apply: {
    type: 'object',
    properties: {
      config: {
        type: 'object',
        propertyNames: { type: 'string' },
        additionalProperties: {},
        description: 'Config patch to apply',
      },
      replace: {
        type: 'boolean',
        description: 'Replace the whole config instead of merging',
      },
    },
    required: ['config'],
    additionalProperties: false,
  },
};

/** The 0.16.0 `meta_list` schema with the changes made on purpose since. */
function metaListNow(old: ToolShape): ToolShape {
  const parameters = structuredClone(old.parameters) as {
    properties: {
      pathPrefix: { description: string };
      filter: { description: string; properties: Record<string, unknown> };
    };
  };
  const filter = parameters.properties.filter;
  filter.description = filter.description.replace(
    'disabled (boolean).',
    'disabled (boolean), errorCode (string: an exact _error.code, e.g. EMPTY_BRIEF_REJECTED for rejected metas).',
  );
  filter.properties.errorCode = { type: 'string' };
  parameters.properties.pathPrefix.description =
    'Only metas in this directory or below it. Give the full path (e.g. "j:/domains/github"; case matters); part of a path matches nothing.';
  return { ...old, parameters };
}

/** What each 0.16.0 tool is now. */
function expectedNow(old: ToolShape): ToolShape {
  if (old.name in JEEVES_0_11)
    return { ...old, parameters: JEEVES_0_11[old.name] };
  return old.name === 'meta_list' ? metaListNow(old) : old;
}

describe('tools against 0.16.0', () => {
  it('registers the same tool names', () => {
    expect(now.map((t) => t.name)).toEqual(before.map((t) => t.name));
  });

  it.each(before.map((t) => [t.name, t] as const))(
    '%s keeps its description and input schema (listed changes applied)',
    (name, old) => {
      expect(now.find((t) => t.name === name)).toEqual(expectedNow(old));
    },
  );
});
