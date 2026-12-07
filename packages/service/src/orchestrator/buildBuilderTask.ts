/**
 * The builder task prompt.
 *
 * @module orchestrator/buildBuilderTask
 */

import type { MetaContext } from '../interfaces/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';
import { offerDecline } from './builderDecline.js';
import {
  appendAncestorContext,
  appendSharedSections,
  buildTemplateContext,
  compileTemplate,
} from './taskCommon.js';

/**
 * Build the builder task prompt.
 *
 * @param ctx - Synthesis context.
 * @param meta - Current meta.json.
 * @param config - Synthesis config.
 * @returns The builder task prompt string.
 */
export function buildBuilderTask(
  ctx: MetaContext,
  meta: MetaJson,
  config: MetaConfig,
): string {
  const sections = [
    `# jeeves-meta · BUILDER · ${ctx.path}`,
    '',
    '## TASK BRIEF (from Architect)',
    meta._builder ?? '(No architect brief available)',
    '',
    '## SCOPE',
    `Path: ${ctx.path}`,
    `Delta files (${ctx.deltaFiles.length.toString()} changed):`,
    ...ctx.deltaFiles.slice(0, config.maxLines).map((f) => `- ${f}`),
  ];

  appendAncestorContext(sections, ctx);

  if (ctx.previousState != null) {
    sections.push(
      '',
      '## PREVIOUS STATE',
      'The following opaque state was returned by the previous synthesis cycle.',
      'Use it to continue progressive work. Update `_state` in your output to',
      'reflect your progress.',
      '',
      '```json',
      JSON.stringify(ctx.previousState, null, 2),
      '```',
    );
  }

  appendSharedSections(sections, ctx, {
    includeSteer: false,
    feedbackHeading: '## FEEDBACK FROM CRITIC',
  });

  sections.push(
    '',
    '## OUTPUT FORMAT',
    '',
    'Respond with ONLY a JSON object. No explanation, no markdown fences, no text before or after.',
    '',
    'Required schema:',
    '{',
    '  "type": "object",',
    '  "required": ["_content"],',
    '  "properties": {',
    '    "_content": { "type": "string", "description": "Markdown narrative synthesis" },',
    '    "_state": { "description": "Opaque state object for progressive work across cycles" }',
    '  },',
    '  "additionalProperties": true',
    '}',
    '',
    'Add any structured fields that capture important facts about this entity',
    '(e.g. status, risks, dependencies, metrics). Use descriptive key names without underscore prefix.',
    'The _content field is the only required key — everything else is domain-driven.',
    '_state is optional: set it to carry state across synthesis cycles for progressive work.',
    '',
    'DIAGRAMS: When diagrams would aid understanding, use PlantUML in fenced code blocks (```plantuml).',
    'PlantUML is rendered natively by the serving infrastructure. NEVER use ASCII art diagrams.',
    '',
    'IMPORTANT: Do not call sessions_spawn or sessions_yield. Read all files directly using the tools',
    'available in your session. Do not attempt to parallelize work by spawning sub-agents.',
  );

  // Offered exactly when a decline is allowed, and not after an invalid
  // one (Decisions 235, 255, 273(a)).
  if (offerDecline(meta)) {
    sections.push(
      '',
      '## DECLINING',
      '',
      'The brief is unchanged since the last build. If your inputs bring no significant change to the',
      'previous synthesis, you may decline instead of rewriting it: respond with ONLY',
      '{ "_unchanged": true, "reason": "<one sentence on why nothing significant changed>" }',
      'The previous synthesis and its fields are then kept as they are.',
    );
  }

  return compileTemplate(
    sections.join('\n'),
    buildTemplateContext(ctx, meta, config),
  );
}
