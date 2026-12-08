/**
 * Croner-based scheduler: each tick auto-seeds, then picks the meta to
 * synthesize next and enqueues it; the queue's runner runs its full
 * cycle. Adaptive backoff and one catch-up tick after a long sequence.
 *
 * @module scheduler
 */

import { Cron } from 'croner';
import type { Logger } from 'pino';

import type { MetaCache } from '../cache.js';
import type { WatcherClient } from '../interfaces/index.js';
import type { SynthesisQueue } from '../queue/index.js';
import type { RuleRegistrar } from '../rules/index.js';
import type { ServiceConfig } from '../schema/config.js';
import { probeWatcher } from '../watcher-client/index.js';
import { seedOne } from './seedOne.js';
import { selectNext } from './selectNext.js';
import type { TickCandidate } from './tier2.js';

export type { TickCandidate } from './tier2.js';

const MAX_BACKOFF_MULTIPLIER = 4;

/**
 * Periodic scheduler that discovers the highest-priority ready phase
 * across all metas and enqueues it for execution.
 *
 * Supports adaptive backoff when no candidates are found and hot-reloadable
 * cron expressions via {@link Scheduler.updateSchedule}.
 */
export class Scheduler {
  private job: Cron | null = null;
  private backoffMultiplier = 1;
  private tickCount = 0;
  private readonly config: ServiceConfig;
  private readonly queue: SynthesisQueue;
  private readonly logger: Logger;
  private readonly watcher: WatcherClient;
  private readonly cache: MetaCache;
  private registrar: RuleRegistrar | null = null;
  private currentExpression: string;
  /** A picked path that owed nothing, skipped on the next tick (227). */
  private skipPath: string | null = null;
  /** Whether a skipped tick armed the catch-up tick (Decision 280). */
  private catchUpArmed = false;
  /** Whether a tick is running. */
  private ticking = false;

  constructor(
    config: ServiceConfig,
    queue: SynthesisQueue,
    logger: Logger,
    watcher: WatcherClient,
    cache: MetaCache,
  ) {
    this.config = config;
    this.queue = queue;
    this.logger = logger;
    this.watcher = watcher;
    this.cache = cache;
    this.currentExpression = config.schedule;
    queue.beforeDequeue(() => this.catchUp());
  }

  /** Set the rule registrar for watcher restart detection. */
  setRegistrar(registrar: RuleRegistrar): void {
    this.registrar = registrar;
  }

  /** Start the cron job. */
  start(): void {
    if (this.job) return;

    this.job = new Cron(this.currentExpression, () => {
      void this.tick();
    });

    this.logger.info({ schedule: this.currentExpression }, 'Scheduler started');
  }

  /** Stop the cron job. */
  stop(): void {
    if (!this.job) return;

    this.job.stop();
    this.job = null;
    this.backoffMultiplier = 1;
    this.catchUpArmed = false;

    this.logger.info('Scheduler stopped');
  }

  /** Hot-reload the cron schedule expression. */
  updateSchedule(expression: string): void {
    this.currentExpression = expression;

    if (this.job) {
      this.job.stop();
      this.job = new Cron(expression, () => {
        void this.tick();
      });

      this.logger.info({ schedule: expression }, 'Schedule updated');
    }
  }

  /** Reset backoff multiplier (call after successful phase execution). */
  resetBackoff(): void {
    if (this.backoffMultiplier > 1) {
      this.logger.debug('Backoff reset after successful phase execution');
    }
    this.backoffMultiplier = 1;
  }

  /**
   * Skip a meta path on the next tick only: a scheduled pick that owed no
   * phase (Decision 227). In memory; nothing is persisted.
   *
   * @param metaPath - The meta's `.meta` path.
   */
  skipNextTick(metaPath: string): void {
    this.skipPath = metaPath;
  }

  /** Whether the scheduler is currently running. */
  get isRunning(): boolean {
    return this.job !== null;
  }

  /** Next scheduled tick time, or null if not running. */
  get nextRunAt(): Date | null {
    if (!this.job) return null;
    return this.job.nextRun() ?? null;
  }

  /**
   * Run the catch-up tick if one is armed: after a sequence, before the
   * queue's next dequeue (Decisions 264, 283(b)). At most one.
   */
  async catchUp(): Promise<void> {
    if (!this.catchUpArmed) return;
    this.catchUpArmed = false;
    await this.tick(true);
  }

  /**
   * One tick (#231; Decisions 227, 240, 249, 264, 280, 283). Auto-seed
   * runs first and queues at most one new meta. A tick that finds a
   * sequence running or queued skips, without advancing the backoff
   * count, and arms one catch-up if a sequence was already running when
   * it began. Otherwise, unless backing off, it selects the next meta:
   * Tier 2 then Tier 1, or Tier 1 alone on a catch-up tick, excluding a
   * path skipped on the last tick.
   *
   * @param catchUp - Whether this is the catch-up tick.
   */
  private async tick(catchUp = false): Promise<void> {
    // Ticks never overlap (4.1.2).
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.runTick(catchUp);
    } finally {
      this.ticking = false;
    }
  }

  /** The body of {@link Scheduler.tick}. */
  private async runTick(catchUp: boolean): Promise<void> {
    const sequenceRunning = this.queue.guard.size > 0;

    const seeded = await seedOne(this.config, this.watcher, this.logger);
    if (seeded) {
      this.resetBackoff();
      this.queue.enqueue(seeded, 'scheduled');
    }

    if (this.queue.isProcessing()) {
      if (sequenceRunning) this.catchUpArmed = true;
      this.logger.info(
        { sequenceRunning, catchUp: this.catchUpArmed },
        'Tick skipped: a sequence is running or queued',
      );
      return;
    }

    // Apply backoff: skip ticks when backing off
    this.tickCount++;
    if (
      this.backoffMultiplier > 1 &&
      this.tickCount % this.backoffMultiplier !== 0
    ) {
      this.logger.trace(
        {
          backoffMultiplier: this.backoffMultiplier,
          tickCount: this.tickCount,
        },
        'Skipping tick (backoff)',
      );
      return;
    }

    const candidate = await this.discoverNextPhase(catchUp);

    if (!candidate) {
      this.backoffMultiplier = Math.min(
        this.backoffMultiplier * 2,
        MAX_BACKOFF_MULTIPLIER,
      );
      this.logger.debug(
        { backoffMultiplier: this.backoffMultiplier },
        'No ready phases found, increasing backoff',
      );
      return;
    }

    this.queue.enqueue(candidate.path, 'scheduled');
    this.logger.info(
      { path: candidate.path, phase: candidate.phase, band: candidate.band },
      'Enqueued phase candidate',
    );

    // Opportunistic watcher restart detection (Decision 116)
    if (this.registrar) {
      const probe = await probeWatcher(this.config.watcherUrl, 3000);
      if (probe.uptime !== undefined) {
        try {
          await this.registrar.checkAndReregister(probe.uptime);
        } catch {
          // Re-registration failed; the health check retries.
        }
      }
    }
  }

  /**
   * Select the next meta with the shared selection function (task 19),
   * excluding the path skipped on the last tick.
   *
   * @param catchUp - Skip Tier 2 (a catch-up tick).
   */
  private async discoverNextPhase(
    catchUp: boolean,
  ): Promise<TickCandidate | null> {
    const skip = this.skipPath;
    this.skipPath = null;
    try {
      const result = await this.cache.get(this.config, this.watcher);
      const entries = result.entries.filter((e) => e.node.metaPath !== skip);
      const { winner, wrote } = await selectNext(
        entries,
        { config: this.config, watcher: this.watcher, logger: this.logger },
        {
          skipTier2: catchUp,
          isGuarded: (path) => this.queue.guard.has(path),
        },
      );
      if (wrote) this.cache.invalidate();
      if (!winner) return null;
      return {
        path: winner.node.metaPath,
        phase: winner.owedPhase,
        band: winner.band,
      };
    } catch (err) {
      this.logger.warn({ err }, 'Failed to discover next phase candidate');
      return null;
    }
  }
}
