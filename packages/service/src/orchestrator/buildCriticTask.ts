/**
 * The critic task prompt.
 *
 * @module orchestrator/buildCriticTask
 */

import type { MetaContext } from '../interfaces/index.js';
import { getDefaultCriticPrompt } from '../prompts/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import {
  appendSharedSections,
  buildTemplateContext,
  compileTemplate,
} from './taskCommon.js';

/**
 * Build the critic task prompt.
 *
 * @param ctx - Synthesis context.
 * @param meta - Current meta.json (with _content already set by builder).
 * @param config - Synthesis config.
 * @returns The critic task prompt string.
 */
export function buildCriticTask(
  ctx: MetaContext,
  meta: MetaJson,
  config: MetaConfig,
): string {
  const sections = [
    `# jeeves-meta · CRITIC · ${ctx.path}`,
    '',
    getDefaultCriticPrompt(),
    '',
    '## SYNTHESIS TO EVALUATE',
    meta._content ?? '(No content produced)',
    '',
    '## SCOPE',
    `Path: ${ctx.path}`,
    `Files in scope: ${ctx.scopeFiles.length.toString()}`,
  ];

  appendSharedSections(sections, ctx, {
    includePreviousContent: false,
    feedbackHeading: '## YOUR PREVIOUS FEEDBACK',
    includeChildMetas: false,
    includeCrossRefs: false,
  });

  sections.push(
    '',
    '## OUTPUT FORMAT',
    'Return your evaluation as Markdown text. Be specific and actionable.',
  );

  return compileTemplate(
    sections.join('\n'),
    buildTemplateContext(ctx, meta, config),
  );
}
