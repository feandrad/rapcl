import {AgentDefinition, AgentEngine, AgentVariantDefinition, RAPclConfig} from "./types.js";
import {
  ConfigValidationError,
  UnknownAgentError,
  UnknownProviderError,
  UnknownVariantError,
} from "./errors.js";

const KEBAB_IDENTIFIER = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The only fields an Agent variant may define. */
export const AGENT_VARIANT_FIELDS: readonly string[] = ["provider", "providerVariant", "access"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

/** An absent, null, or empty identifier means "inherit from the Agent". */
function isAbsent(value: unknown): boolean {
  return value === undefined || value === null || value === "";
}

/**
 * Returns the structural problems of an Agent's "variants" declaration: the
 * ones every resolver rejects before it selects an engine. An absent or null
 * declaration has none. Cross-file checks (the provider exists, the provider
 * variant exists) and strict field checks belong to validateConfig().
 */
export function agentVariantDeclarationErrors(agentId: string, variants: unknown): string[] {
  if (variants === undefined || variants === null) {
    return [];
  }
  if (!isPlainObject(variants)) {
    return [`Agent "${agentId}" field "variants" must be an object of Agent variants.`];
  }

  const errors: string[] = [];
  for (const [variantId, variant] of Object.entries(variants)) {
    const label = `Variant "${variantId}" on agent "${agentId}"`;
    if (!KEBAB_IDENTIFIER.test(variantId)) {
      errors.push(`${label} must have a kebab-case identifier.`);
    }
    if (!isPlainObject(variant)) {
      errors.push(`${label} must be an object.`);
      continue;
    }
    for (const field of ["provider", "providerVariant"]) {
      const value = variant[field];
      if (isAbsent(value)) {
        continue;
      }
      if (typeof value !== "string" || !KEBAB_IDENTIFIER.test(value)) {
        errors.push(`${label} field "${field}" must be a kebab-case identifier.`);
      }
    }
  }
  return errors;
}

/**
 * Reads the Agent variants of an Agent definition.
 * Throws ConfigValidationError when the declaration is structurally invalid.
 */
export function readAgentVariants(
  agentId: string,
  agentDef: AgentDefinition
): Readonly<Record<string, AgentVariantDefinition>> {
  const errors = agentVariantDeclarationErrors(agentId, agentDef.variants);
  if (errors.length > 0) {
    throw new ConfigValidationError(errors);
  }
  return agentDef.variants ?? {};
}

/**
 * Selects the engine of an Agent without consulting providers.json.
 *
 * - No variant: the Agent's own provider and access.
 * - The variant is an Agent variant: that variant's engine. Fields it does not
 *   define are inherited from the Agent; its provider variant is its own
 *   "providerVariant" or none.
 * - Otherwise the variant names a variant of the Agent's provider, as it did
 *   before Agent variants existed.
 *
 * An Agent variant wins over a provider variant of the same name.
 */
export function pickAgentEngine(
  config: RAPclConfig,
  agentId: string,
  variantId?: string
): AgentEngine {
  const agentDef = config.agents[agentId];
  if (!hasOwn(config.agents, agentId) || !agentDef) {
    throw new UnknownAgentError(agentId);
  }

  const variants = readAgentVariants(agentId, agentDef);
  if (variantId && hasOwn(variants, variantId)) {
    const variant = variants[variantId] as AgentVariantDefinition;
    return {
      providerId: isAbsent(variant.provider) ? agentDef.provider : (variant.provider as string),
      providerVariant: isAbsent(variant.providerVariant) ? undefined : variant.providerVariant,
      agentVariant: variantId,
      access: variant.access === undefined ? agentDef.access : variant.access,
    };
  }

  return {
    providerId: agentDef.provider,
    providerVariant: variantId || undefined,
    access: agentDef.access,
  };
}

/**
 * Selects the engine of an Agent and verifies it against providers.json.
 *
 * Throws UnknownAgentError, ConfigValidationError (invalid "variants"
 * declaration), UnknownProviderError (the engine's provider does not exist), or
 * UnknownVariantError (the variant is neither an Agent variant nor a variant of
 * the engine's provider). When the Agent declares variants, the
 * UnknownVariantError names them.
 */
export function selectAgentEngine(
  config: RAPclConfig,
  agentId: string,
  variantId?: string
): AgentEngine {
  const engine = pickAgentEngine(config, agentId, variantId);

  const provider = config.providers[engine.providerId];
  if (!hasOwn(config.providers, engine.providerId) || !provider) {
    throw new UnknownProviderError(engine.providerId);
  }

  const providerVariants: unknown = provider.variants;
  if (
    engine.providerVariant &&
    !(isPlainObject(providerVariants) && hasOwn(providerVariants, engine.providerVariant))
  ) {
    throw new UnknownVariantError(engine.providerVariant, engine.providerId, {
      agentId,
      variants: Object.keys(config.agents[agentId]?.variants ?? {}).sort(),
    });
  }

  return engine;
}
