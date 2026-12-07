/**
 * Abstraction over the jeeves-watcher HTTP API.
 *
 * The service uses this for filesystem enumeration (POST /walk) and
 * virtual rule registration (POST /rules/register). Archives are read from
 * disk since 0.21.0 (#233), so no production client implements `scan`.
 *
 * @module interfaces/WatcherClient
 */

/** An inference rule to register with the watcher. */
export interface InferenceRuleSpec {
  /** Rule name. */
  name: string;
  /** Rule description. */
  description: string;
  /** JSON Schema match criteria. */
  match: Record<string, unknown>;
  /** Schema array with set keywords. */
  schema: unknown[];
  /** Declarative render config. */
  render?: Record<string, unknown>;
  /** Handlebars template name. */
  template?: string;
  /** Render output format. */
  renderAs?: string;
}

/** Request shape for watcher scan queries. */
export interface WatcherScanRequest {
  filter: Record<string, unknown>;
  limit?: number;
  cursor?: string;
  fields?: string[];
  countOnly?: boolean;
}

/** A single point returned from watcher scan. */
export interface WatcherScanPoint {
  id?: string | number;
  payload?: Record<string, unknown>;
}

/** Response shape for watcher scan queries. */
export interface WatcherScanResult {
  points: WatcherScanPoint[];
  cursor: string | null;
}

/**
 * Interface for watcher HTTP operations.
 *
 * Implementations handle retry with backoff internally.
 */
export interface WatcherClient {
  /**
   * Register virtual inference rules with the watcher.
   *
   * @param source - Source identifier (e.g. 'jeeves-meta').
   * @param rules - Array of inference rules to register.
   */
  registerRules(source: string, rules: InferenceRuleSpec[]): Promise<void>;

  /**
   * Walk filesystem using glob patterns.
   *
   * @param globs - Array of glob patterns to match against.
   * @returns Promise resolving to array of matching file paths.
   */
  walk(globs: string[]): Promise<string[]>;

  /**
   * Run a filter-only point scan against the watcher index.
   *
   * Unused by the service since 0.21.0, which reads archives from disk.
   * Kept, optional, for test doubles that define it: the wire harness's
   * watcher double, which answers 0.19.0's archive scans when
   * `scripts/capture-wire.ts` runs it at that tag, and the route tests'
   * `makeTestWatcher`, whose `scan` mock `metas.archive.test.ts` asserts is
   * never called.
   *
   * @param request - Scan filter, pagination, and projection options.
   * @returns Matching points and the next cursor.
   */
  scan?(request: WatcherScanRequest): Promise<WatcherScanResult>;
}
