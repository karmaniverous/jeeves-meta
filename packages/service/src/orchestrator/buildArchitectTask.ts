/**
 * The architect task prompt.
 *
 * @module orchestrator/buildArchitectTask
 */

import type { MetaContext } from '../interfaces/index.js';
import { getDefaultArchitectPrompt } from '../prompts/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import { condenseScopeFiles } from './contextPackage.js';
import {
  appendAncestorContext,
  appendSharedSections,
  buildTemplateContext,
  compileTemplate,
} from './taskCommon.js';

/**
 * Build the architect task prompt.
 *
 * @param ctx - Synthesis context.
 * @param meta - Current meta.json.
 * @param config - Synthesis config.
 * @returns The architect task prompt string.
 */
export function buildArchitectTask(
  ctx: MetaContext,
  meta: MetaJson,
  config: MetaConfig,
): string {
  const sections = [
    `# jeeves-meta · ARCHITECT · ${ctx.path}`,
    '',
    getDefaultArchitectPrompt(),
    '',
    '## SCOPE',
    `Path: ${ctx.path}`,
    `Total files in scope: ${ctx.scopeFiles.length.toString()}`,
    `Files changed since last synthesis: ${ctx.deltaFiles.length.toString()}`,
    '',
    '### File listing (scope)',
    condenseScopeFiles(ctx.scopeFiles),
  ];

  appendAncestorContext(sections, ctx);

  // Inject previous _builder so architect can see its own prior output
  if (meta._builder) {
    sections.push('', '## PREVIOUS TASK BRIEF', meta._builder);
  }

  appendSharedSections(sections, ctx);

  if (ctx.archives.length > 0) {
    sections.push(
      '',
      '## ARCHIVE HISTORY',
      `${ctx.archives.length.toString()} previous synthesis snapshots available in .meta/archive/.`,
      'Review these to understand how the synthesis has evolved over time.',
    );
  }

  return compileTemplate(
    sections.join('\n'),
    buildTemplateContext(ctx, meta, config),
  );
}
