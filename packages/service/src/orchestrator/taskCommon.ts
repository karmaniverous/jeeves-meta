/**
 * What the three task prompts share: the Handlebars template context and
 * the context sections (child and cross-referenced metas, steer, previous
 * synthesis and feedback).
 *
 * Prompts are compiled as Handlebars templates with access to config,
 * meta, and scope context. The architect can write template expressions
 * into its _builder output; these resolve when the builder task is compiled.
 *
 * @module orchestrator/taskCommon
 */

import Handlebars from 'handlebars';

Handlebars.registerHelper('gt', (a: number, b: number) => a > b);

import type { MetaContext } from '../interfaces/index.js';
import type { MetaConfig, MetaJson } from '../schema/index.js';

/** Template context available to all prompt templates. */
interface TemplateContext {
  config: MetaConfig;
  meta: MetaJson;
  scope: {
    fileCount: number;
    deltaCount: number;
    childCount: number;
    crossRefCount: number;
  };
}

/** Build the template context from synthesis inputs. */
export function buildTemplateContext(
  ctx: MetaContext,
  meta: MetaJson,
  config: MetaConfig,
): TemplateContext {
  return {
    config,
    meta,
    scope: {
      fileCount: ctx.scopeFiles.length,
      deltaCount: ctx.deltaFiles.length,
      childCount: Object.keys(ctx.childMetas).length,
      crossRefCount: Object.keys(ctx.crossRefMetas).length,
    },
  };
}

/**
 * Compile a string as a Handlebars template with the given context.
 * Returns the original string unchanged if compilation fails.
 */
export function compileTemplate(
  text: string,
  context: TemplateContext,
): string {
  try {
    return Handlebars.compile(text, { noEscape: true })(context);
  } catch {
    return text;
  }
}

/**
 * Append a keyed record of meta outputs as subsections, if non-empty.
 *
 * @param condenseMissing - When true, null entries are condensed into a
 *   path listing (delta-aware child metas). When false, null entries get
 *   individual subsections with "(not yet synthesized)" (cross-refs).
 */
function appendMetaSections(
  sections: string[],
  heading: string,
  metas: Record<string, unknown>,
  condenseMissing: boolean = false,
  changed: ReadonlySet<string> = new Set(),
): void {
  if (Object.keys(metas).length === 0) return;

  if (!condenseMissing) {
    // Every entry gets a subsection; one new to this build is marked.
    sections.push('', heading);
    for (const [path, content] of Object.entries(metas)) {
      const mark = changed.has(path) ? ' (changed since the last build)' : '';
      sections.push(
        `### ${path}${mark}`,
        typeof content === 'string' ? content : '(not yet synthesized)',
      );
    }
    return;
  }

  // Delta-aware: separate entries into three categories (#169).
  // - string content → full subsection (delta child with content)
  // - null → non-delta, already folded into previous synthesis
  // - undefined → delta child not yet synthesized
  const withContent: [string, string][] = [];
  const unchanged: string[] = [];
  const notYetSynthesized: string[] = [];
  for (const [path, content] of Object.entries(metas)) {
    if (typeof content === 'string') {
      withContent.push([path, content]);
    } else if (content === null) {
      unchanged.push(path);
    } else {
      notYetSynthesized.push(path);
    }
  }

  sections.push('', heading);
  for (const [path, content] of withContent) {
    sections.push(`### ${path}`, content);
  }
  if (notYetSynthesized.length > 0) {
    sections.push(
      '',
      `### Not yet synthesized (${notYetSynthesized.length.toString()})`,
      ...notYetSynthesized.map((p) => `- ${p}`),
    );
  }
  if (unchanged.length > 0) {
    sections.push(
      '',
      `### Other children (${unchanged.length.toString()} \u2014 unchanged since last synthesis)`,
      ...unchanged.map((p) => `- ${p}`),
    );
  }
}

/** Inject nearest ancestor's organizational context, if available. */
export function appendAncestorContext(
  sections: string[],
  ctx: MetaContext,
): void {
  if (ctx.ancestorBuilder) {
    sections.push('', '## PARENT ORGANIZATIONAL CONTEXT', ctx.ancestorBuilder);
  }
}

/** Append optional context sections shared across all step prompts. */
export function appendSharedSections(
  sections: string[],
  ctx: MetaContext,
  options?: {
    includeSteer?: boolean;
    includePreviousContent?: boolean;
    includePreviousFeedback?: boolean;
    feedbackHeading?: string;
    includeChildMetas?: boolean;
    includeCrossRefs?: boolean;
  },
): void {
  const opts = {
    includeSteer: true,
    includePreviousContent: true,
    includePreviousFeedback: true,
    feedbackHeading: '## PREVIOUS FEEDBACK',
    includeChildMetas: true,
    includeCrossRefs: true,
    ...options,
  };

  if (opts.includeSteer && ctx.steer) {
    sections.push('', '## STEERING PROMPT', ctx.steer);
  }

  if (opts.includePreviousContent && ctx.previousContent) {
    sections.push('', '## PREVIOUS SYNTHESIS', ctx.previousContent);
  }

  if (opts.includePreviousFeedback && ctx.previousFeedback) {
    sections.push('', opts.feedbackHeading, ctx.previousFeedback);
  }

  if (opts.includeChildMetas) {
    appendMetaSections(sections, '## CHILD META OUTPUTS', ctx.childMetas, true);
  }

  if (opts.includeCrossRefs) {
    appendMetaSections(
      sections,
      '## CROSS-REFERENCED METAS',
      ctx.crossRefMetas,
      false,
      new Set(ctx.newCrossRefs),
    );
  }
}
