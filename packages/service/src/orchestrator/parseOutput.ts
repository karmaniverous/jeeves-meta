/**
 * Parse subprocess outputs for each synthesis step.
 *
 * - Architect: returns text \> _builder
 * - Builder: returns JSON \> _content + structured fields
 * - Critic: returns text \> _feedback
 *
 * @module orchestrator/parseOutput
 */

/** A worker's closing message, stripped when it lands in the output. A builder output of only this is a decline. */
const ANNOUNCE_SKIP = 'ANNOUNCE_SKIP';

/** Strip a trailing ANNOUNCE_SKIP sentinel from raw output. */
function stripSentinel(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.endsWith(ANNOUNCE_SKIP)
    ? trimmed.slice(0, -ANNOUNCE_SKIP.length).trim()
    : trimmed;
}

/** Parsed builder output. */
export interface BuilderOutput {
  /** Narrative synthesis content. */
  content: string;
  /** Additional structured fields (non-underscore keys). */
  fields: Record<string, unknown>;
  /** Opaque state for progressive synthesis, if provided by the builder. */
  state?: unknown;
}

/**
 * Parse architect output. The architect returns a task brief as text.
 *
 * @param output - Raw subprocess output.
 * @returns The task brief string.
 */
export function parseArchitectOutput(output: string): string {
  return stripSentinel(output);
}

/**
 * Parse builder output. The builder returns JSON with _content and optional fields.
 *
 * Attempts JSON extraction via multiple strategies. Returns null if all strategies fail
 * (e.g. the output is plain text, self-talk, or a sub-agent delegation response).
 *
 * @param output - Raw subprocess output.
 * @returns Parsed builder output, or null if output is not valid builder JSON.
 */
export function parseBuilderOutput(output: string): BuilderOutput | null {
  return findJsonObject(output, toBuilderOutput);
}

/** A builder's decline (Decisions 235, 247). */
export interface BuilderDecline {
  /** Why the inputs bring no significant change; `ANNOUNCE_SKIP` for the sentinel. */
  reason: string;
}

/**
 * Parse a builder decline: `{ "_unchanged": true, "reason": "…" }`, found
 * as builder JSON is, or an output of exactly `ANNOUNCE_SKIP` (Decision
 * 247). A missing or non-string reason reads as empty. An output that
 * also holds valid builder JSON anywhere is a build, not a decline, so a
 * synthesis is never discarded for a decline the model only considered.
 *
 * @param output - Raw subprocess output.
 * @returns The decline, or null when the output is not one.
 */
export function parseBuilderDecline(output: string): BuilderDecline | null {
  if (output.trim() === ANNOUNCE_SKIP) return { reason: ANNOUNCE_SKIP };
  if (parseBuilderOutput(output)) return null;
  return findJsonObject(output, (parsed) =>
    parsed._unchanged === true
      ? {
          reason: typeof parsed.reason === 'string' ? parsed.reason : '',
        }
      : null,
  );
}

/**
 * Find the first JSON object in raw output that `accept` turns into a
 * result: the whole output, then fenced blocks (last first), then the
 * outermost braces.
 */
function findJsonObject<T>(
  output: string,
  accept: (parsed: Record<string, unknown>) => T | null,
): T | null {
  const trimmed = stripSentinel(output);
  const candidates = [trimmed];

  // Fenced code blocks, last first: models often narrate, then output.
  const fencePattern = /```(?:json)?\s*([\s\S]*?)```/g;
  const fences: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = fencePattern.exec(trimmed)) !== null) {
    fences.push(match[1].trim());
  }
  candidates.push(...fences.reverse());

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace)
    candidates.push(trimmed.substring(firstBrace, lastBrace + 1));

  for (const candidate of candidates) {
    const parsed = tryParseObject(candidate);
    const result = parsed && accept(parsed);
    if (result) return result;
  }
  return null;
}

/** Parse a string as a JSON object, or null. */
function tryParseObject(str: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(str);
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Builder output fields from a parsed JSON object, or null without content. */
function toBuilderOutput(
  parsed: Record<string, unknown>,
): BuilderOutput | null {
  const content =
    typeof parsed._content === 'string'
      ? parsed._content
      : typeof parsed.content === 'string'
        ? parsed.content
        : null;
  if (content === null) return null;

  // _state is the ONLY underscore key the builder is allowed to set.
  const state = '_state' in parsed ? parsed._state : undefined;

  const fields: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (!key.startsWith('_') && key !== 'content') fields[key] = value;
  }

  return { content, fields, ...(state !== undefined ? { state } : {}) };
}

/**
 * Parse critic output. The critic returns evaluation text.
 *
 * @param output - Raw subprocess output.
 * @returns The feedback string.
 */
export function parseCriticOutput(output: string): string {
  return stripSentinel(output);
}
