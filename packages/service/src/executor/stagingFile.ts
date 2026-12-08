/**
 * The output staging file a spawned session writes: the delivery
 * instruction appended to its task, reading the file once, and removing
 * it. Local filesystem I/O.
 *
 * @module executor/stagingFile
 */

import { existsSync, readFileSync, unlinkSync } from 'node:fs';

/**
 * Append the output-delivery instruction to a task.
 *
 * @param task - The phase's task prompt.
 * @param outputPath - Where the session writes its output.
 * @returns The task the session receives.
 */
export function withOutputDelivery(task: string, outputPath: string): string {
  return (
    task +
    '\n\n## OUTPUT DELIVERY\n\n' +
    'Write your complete output to a file using the Write tool at:\n' +
    outputPath +
    '\n\n' +
    'After writing the file, your final message must be exactly: ANNOUNCE_SKIP'
  );
}

/**
 * Remove an output file if it exists (best effort).
 *
 * @param outputPath - The file.
 */
export function cleanupOutputFile(outputPath: string): void {
  try {
    if (existsSync(outputPath)) unlinkSync(outputPath);
  } catch {
    /* best-effort cleanup */
  }
}

/**
 * Read and remove the output file.
 *
 * @param outputPath - The file.
 * @returns Its content, or undefined when it does not exist yet.
 */
export function readStagingFile(outputPath: string): string | undefined {
  if (!existsSync(outputPath)) return undefined;
  try {
    return readFileSync(outputPath, 'utf8');
  } finally {
    cleanupOutputFile(outputPath);
  }
}
