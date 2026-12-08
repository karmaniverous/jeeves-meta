/**
 * Read an OpenClaw session's history: message text for the fallback, a
 * timeout stop reason, a yielded session, and the tools it called. Pure;
 * the shapes follow the 2026-12-07 gateway spike (Decision 288).
 *
 * @module executor/sessionHistory
 */

/** A content block of a history message. */
export interface HistoryBlock {
  type: string;
  text?: string;
  name?: string;
  arguments?: unknown;
}

/** One `sessions_history` message. */
export interface HistoryMessage {
  role: string;
  content?: string | HistoryBlock[];
  stopReason?: string;
  customType?: string;
}

/** The sentinel a synthesis session ends with after writing its file. */
const ANNOUNCE_SKIP = 'ANNOUNCE_SKIP';

/** The deferred-tool wrapper's tool name: `arguments.id` names the tool. */
const WRAPPER = 'tool_call';

/** The custom message type that records a wrapped call's nested call. */
const NESTED_TOOL = 'openclaw.nested-tool.v1';

const blocksOf = (message: HistoryMessage): HistoryBlock[] =>
  Array.isArray(message.content) ? message.content : [];

/**
 * The tool a `toolCall` block calls: its `name`, or for the deferred-tool
 * wrapper, its `arguments.id` (Decision 292(b)).
 */
function calledTool(block: HistoryBlock): string | undefined {
  if (block.type !== 'toolCall') return undefined;
  if (block.name !== WRAPPER) return block.name;
  const args = block.arguments as { id?: unknown } | undefined;
  return typeof args?.id === 'string' ? args.id : undefined;
}

/**
 * Plain text of a message, or undefined when it has none or is only the
 * `ANNOUNCE_SKIP` sentinel.
 *
 * @param content - A message's content.
 * @returns Its text.
 */
export function messageText(
  content: HistoryMessage['content'],
): string | undefined {
  if (!content) return undefined;
  const text =
    typeof content === 'string'
      ? content
      : content
          .filter((b) => b.type === 'text' && b.text)
          .map((b) => b.text)
          .join('\n');
  return text && text.trim() !== ANNOUNCE_SKIP ? text : undefined;
}

/**
 * The text of the last assistant message that has any: the fallback when
 * a session wrote no output file.
 *
 * @param messages - The session's history.
 * @returns The text, or undefined when no assistant message has any.
 */
export function lastAssistantText(
  messages: HistoryMessage[],
): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'assistant') continue;
    const text = messageText(messages[i].content);
    if (text !== undefined) return text;
  }
  return undefined;
}

/**
 * Whether the history ends on a timeout stop reason. Does not decide
 * completion: `sessions_list` does (#200).
 *
 * @param messages - The session's history.
 * @returns True when the last message is an assistant timeout.
 */
export function historyTimedOut(messages: HistoryMessage[]): boolean {
  const last = messages.at(-1);
  return last?.role === 'assistant' && last.stopReason === 'timeout';
}

/**
 * Whether the session is yielded: its last assistant message calls
 * `sessions_yield`, directly or through the wrapper (Decision 292).
 *
 * @param messages - The session's history.
 * @returns True when the last assistant message yields.
 */
export function isYielded(messages: HistoryMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'assistant') continue;
    return blocksOf(messages[i]).some(
      (b) => calledTool(b) === 'sessions_yield',
    );
  }
  return false;
}

/**
 * Whether the history calls a tool anywhere: an assistant `toolCall` block
 * (direct or wrapped) or a wrapped call's nested `custom` record
 * (Decisions 288, 292(b)).
 *
 * @param messages - The session's history.
 * @param tool - The tool name.
 * @returns True when some message calls it.
 */
export function callsTool(messages: HistoryMessage[], tool: string): boolean {
  return messages.some(
    (m) =>
      (m.role === 'assistant' ||
        (m.role === 'custom' && m.customType === NESTED_TOOL)) &&
      blocksOf(m).some((b) => calledTool(b) === tool),
  );
}
