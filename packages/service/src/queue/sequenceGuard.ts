/**
 * The sequence guard: the in-process set of meta paths a sequence is
 * running on (Decisions 242, 256). It gives a sequence exclusivity over its
 * meta for hours, where `.lock` keeps only its per-phase staging role.
 * In memory only; paths compare with or without their `.meta` suffix.
 *
 * @module queue/sequenceGuard
 */

/**
 * Strip a trailing `.meta` segment, so a meta path and its owner path
 * compare equal.
 *
 * @param p - A meta path or owner path.
 * @returns The owner path.
 */
export function normQueuePath(p: string): string {
  return p.endsWith('.meta') ? p.slice(0, -5).replace(/[/\\]$/, '') : p;
}

/** The set of paths a sequence holds. */
export class SequenceGuard {
  private readonly paths = new Set<string>();

  /**
   * Add a path.
   *
   * @param path - A meta or owner path.
   * @returns False when the path was already guarded.
   */
  enter(path: string): boolean {
    const norm = normQueuePath(path);
    if (this.paths.has(norm)) return false;
    this.paths.add(norm);
    return true;
  }

  /**
   * Remove a path.
   *
   * @param path - A meta or owner path.
   */
  leave(path: string): void {
    this.paths.delete(normQueuePath(path));
  }

  /**
   * Whether a path is guarded.
   *
   * @param path - A meta or owner path.
   */
  has(path: string): boolean {
    return this.paths.has(normQueuePath(path));
  }

  /** Whether any path is guarded. */
  get size(): number {
    return this.paths.size;
  }
}
