/**
 * Synthesis queue.
 *
 * Layer 1: Current — the single item currently executing (at most one).
 * Layer 2: Pending — items enqueued via POST /synthesize (targeted) or
 *          scheduler tick (automatic). FIFO, ahead of automatic candidates.
 * Layer 3: Automatic — computed on read (GET /queue), not persisted. All
 *          metas with a pending phase, ranked by scheduler priority.
 *
 * @module queue
 */

import type { Logger } from 'pino';

import type { PhaseName } from '../schema/meta.js';
import { normQueuePath, SequenceGuard } from './sequenceGuard.js';

/**
 * Where a queue entry came from: the scheduler's tick, or a manual trigger
 * (`POST /synthesize`), which lifts a rejection (Decisions 244, 254).
 */
export type QueueOrigin = 'scheduled' | 'manual';

/** An entry in the synthesis queue. */
export interface QueueEntry {
  path: string;
  enqueuedAt: string;
  origin: QueueOrigin;
}

/** The currently executing item with phase info. */
export interface CurrentItem {
  path: string;
  phase: PhaseName;
  startedAt: string;
}

/** Result returned by {@link SynthesisQueue.enqueue}. */
export interface EnqueueResult {
  position: number;
  alreadyQueued: boolean;
}

/** Snapshot of queue state for the /status endpoint. */
export interface QueueState {
  depth: number;
  items: Array<{ path: string; enqueuedAt: string }>;
}

const DEPTH_WARNING_THRESHOLD = 3;

/**
 * Synthesis queue.
 *
 * Only one synthesis runs at a time. Explicitly enqueued items
 * take priority over automatic (computed-on-read) candidates.
 */
export class SynthesisQueue {
  private entries: QueueEntry[] = [];
  private currentPhaseItem: CurrentItem | null = null;
  private processing = false;
  private logger: Logger;
  private onEnqueueCallback: (() => void) | null = null;
  private beforeDequeueCallback: (() => Promise<void>) | null = null;
  /** The paths a sequence is running on (Decision 242). */
  readonly guard = new SequenceGuard();
  /** The running sequence's abort flag (Decisions 243, 256). */
  private sequenceAbort = new AbortController();
  /** Set once the service shuts down: nothing more is dequeued. */
  private closed = false;
  /** The running {@link SynthesisQueue.processQueue}, if any. */
  private processingDone: Promise<void> = Promise.resolve();

  constructor(logger: Logger) {
    this.logger = logger;
  }

  /** Set a callback to invoke when a new (non-duplicate) item is enqueued. */
  onEnqueue(callback: () => void): void {
    this.onEnqueueCallback = callback;
  }

  /**
   * Set a callback run after each sequence, before the next dequeue: the
   * scheduler's catch-up tick (Decision 283(b)).
   */
  beforeDequeue(callback: () => Promise<void>): void {
    this.beforeDequeueCallback = callback;
  }

  // ── Enqueue / dequeue ──────────────────────────────────────────────

  /**
   * Add an entry to the queue.
   * Deduped by path, against the queue and the sequence guard (Decision
   * 256). Returns position and whether already queued. When a queued path
   * is enqueued again, `manual` wins over `scheduled` (Decision 282(g)).
   *
   * @param path - The meta path.
   * @param origin - Where the entry comes from (default `scheduled`).
   */
  enqueue(path: string, origin: QueueOrigin = 'scheduled'): EnqueueResult {
    const norm = normQueuePath(path);

    // A path a sequence is running on is already queued.
    if (this.guard.has(path)) return { position: 0, alreadyQueued: true };

    // Check if already in queue
    const existing = this.entries.findIndex(
      (e) => normQueuePath(e.path) === norm,
    );
    if (existing !== -1) {
      if (origin === 'manual') this.entries[existing].origin = 'manual';
      return { position: existing, alreadyQueued: true };
    }

    this.entries.push({
      path,
      enqueuedAt: new Date().toISOString(),
      origin,
    });

    const position = this.entries.length - 1;

    if (this.entries.length > DEPTH_WARNING_THRESHOLD) {
      this.logger.warn(
        { depth: this.entries.length },
        'Queue depth exceeds threshold',
      );
    }

    this.onEnqueueCallback?.();
    return { position, alreadyQueued: false };
  }

  /** Dequeue the next entry, or undefined if empty. */
  dequeue(): QueueEntry | undefined {
    return this.entries.shift();
  }

  /** Get all queued entries (shallow copy). */
  get items(): QueueEntry[] {
    return [...this.entries];
  }

  /** Number of items waiting in the queue (excludes current). */
  get depth(): number {
    return this.entries.length;
  }

  /** Remove all pending items, not the running one; returns how many. */
  clear(): number {
    const count = this.entries.length;
    this.entries = [];
    return count;
  }

  /** Check whether a path is in the queue or in a running sequence. */
  has(path: string): boolean {
    const norm = normQueuePath(path);
    if (this.guard.has(path)) return true;
    return this.entries.some((e) => normQueuePath(e.path) === norm);
  }

  /**
   * Whether a sequence is running or waiting: the sequence guard or the
   * queue is non-empty (Decision 279(e)).
   */
  isProcessing(): boolean {
    return this.guard.size > 0 || this.entries.length > 0;
  }

  // ── Current-item tracking ──────────────────────────────────────────

  /** Set the currently executing phase item. */
  setCurrentPhase(path: string, phase: PhaseName): void {
    this.currentPhaseItem = {
      path,
      phase,
      startedAt: new Date().toISOString(),
    };
  }

  /**
   * Point `queue.current` at the next owed phase between phases, keeping
   * the last phase's start time (Decision 256).
   *
   * @param phase - The phase the sequence owes next.
   */
  setNextPhase(phase: PhaseName): void {
    if (this.currentPhaseItem) this.currentPhaseItem.phase = phase;
  }

  /** Clear the current phase item. */
  clearCurrentPhase(): void {
    this.currentPhaseItem = null;
  }

  /** The currently executing phase item, or null. */
  get currentPhase(): CurrentItem | null {
    return this.currentPhaseItem;
  }

  // ── Sequence abort and shutdown ───────────────────────────────────

  /**
   * Start a sequence: a fresh abort flag (Decision 256).
   *
   * @returns The signal the sequence observes.
   */
  beginSequence(): AbortSignal {
    this.sequenceAbort = new AbortController();
    return this.sequenceAbort.signal;
  }

  /** Abort the running sequence: its running phase, and every later one. */
  requestAbort(): void {
    this.sequenceAbort.abort();
  }

  /**
   * Shut the queue: drop pending entries, dequeue nothing more, abort the
   * running sequence.
   *
   * @returns Settles when the running sequence has ended.
   */
  close(): Promise<void> {
    this.closed = true;
    this.entries = [];
    this.requestAbort();
    return this.processingDone;
  }

  // ── Queue state ────────────────────────────────────────────────────

  /** Return a snapshot of queue state for the /status endpoint. */
  getState(): QueueState {
    return {
      depth: this.entries.length,
      items: this.entries.map((e) => ({
        path: e.path,
        enqueuedAt: e.enqueuedAt,
      })),
    };
  }

  // ── Processing ─────────────────────────────────────────────────────

  /**
   * Process queued items one at a time until the queue is empty.
   *
   * Re-entry is prevented: if already processing, the call returns
   * immediately. Errors are logged and do not block subsequent items.
   *
   * @param synthesizeFn - Async function that runs one entry's sequence.
   */
  processQueue(
    synthesizeFn: (entry: QueueEntry) => Promise<void>,
  ): Promise<void> {
    if (this.processing || this.closed) return Promise.resolve();

    this.processing = true;
    this.processingDone = this.drain(synthesizeFn);
    return this.processingDone;
  }

  /** Run the before-dequeue callback; a failure is logged. */
  private async runBeforeDequeue(): Promise<void> {
    if (this.closed || !this.beforeDequeueCallback) return;
    try {
      await this.beforeDequeueCallback();
    } catch (err) {
      this.logger.error({ err }, 'Before-dequeue callback failed');
    }
  }

  /** Run entries until the queue is empty or closed. */
  private async drain(
    synthesizeFn: (entry: QueueEntry) => Promise<void>,
  ): Promise<void> {
    try {
      let next = this.dequeue();
      while (next) {
        try {
          await synthesizeFn(next);
        } catch (err) {
          this.logger.error({ path: next.path, err }, 'Synthesis failed');
        }
        this.clearCurrentPhase();
        await this.runBeforeDequeue();
        next = this.closed ? undefined : this.dequeue();
      }
    } finally {
      this.clearCurrentPhase();
      this.processing = false;
    }
  }
}
