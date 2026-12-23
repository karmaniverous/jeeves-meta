/**
 * Shared component descriptor constants for jeeves-meta.
 *
 * Single source of truth consumed by both the service descriptor and
 * the OpenClaw plugin registration.
 */

/** Shared jeeves-meta component descriptor constants. */
export const META_COMPONENT = {
  /** Component name, as in the config folder `jeeves-meta`. */
  name: 'meta',
  /** npm package of the service. */
  servicePackage: '@karmaniverous/jeeves-meta',
  /** npm package of the OpenClaw plugin. */
  pluginPackage: '@karmaniverous/jeeves-meta-openclaw',
  /** Port the service listens on unless its config says otherwise. */
  defaultPort: 1938,
  /** Name of the service's config file in its config folder. */
  configFileName: 'config.json',
} as const;
