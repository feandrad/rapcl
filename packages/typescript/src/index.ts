/**
 * RAPcl — Reusable Agent/Provider Configuration Layer
 * Reference Implementation Core
 */

// Types
export * from "./types.js";

// Errors
export * from "./errors.js";

// Parser and normalizer
export {
  parseInvocation,
  normalizeInvocation,
} from "./parser.js";

// Merging
export {
  deepMerge,
} from "./merge.js";

// Resolution
export {
  resolveProvider,
  resolveVariant,
  resolveAgent,
  resolveInvocation,
} from "./resolution.js";

// Agent engine selection (Agent variants)
export {
  selectAgentEngine,
} from "./engine.js";

// Discovery
export {
  listAgents,
  getAgent,
  listCapabilities,
  getCapability,
  getAgentAccess,
  listHarnesses,
  getHarness,
} from "./discovery.js";

// Catalog and metadata
export {
  loadModelCatalog,
  applyLocalModelOverrides,
  parseDurationToMs,
} from "./catalog.js";

// Validation
export {
  validateConfig,
  assertValidConfig,
} from "./validation.js";

// Loader
export {
  loadConfig,
} from "./loader.js";

// Secrets and safe diagnostics
export {
  interpolateEnvString,
  interpolateEnvDeep,
  redactSecrets,
  isSensitiveKey,
} from "./secrets.js";
