import {
    AgentDefinition,
    EffectiveProvider,
    InvocationReference,
    ProviderDefinition,
    RAPclConfig,
    ResolvedInvocation,
    RuntimeOverrides,
    VariantDefinition,
} from "./types.js";
import {UnknownAgentError, UnknownProviderError, UnknownVariantError,} from "./errors.js";
import {parseInvocation} from "./parser.js";
import {deepMerge} from "./merge.js";
import {getAgent} from "./discovery.js";
import {selectAgentEngine} from "./engine.js";
import {interpolateEnvDeep} from "./secrets.js";

/**
 * Resolves a ProviderDefinition by ID.
 * Throws UnknownProviderError if not found.
 */
export function resolveProvider(
  config: RAPclConfig,
  providerId: string
): ProviderDefinition {
  const provider = config.providers[providerId];
  if (!provider) {
    throw new UnknownProviderError(providerId);
  }
  return provider;
}

/**
 * Resolves a VariantDefinition from a Provider.
 * Throws UnknownVariantError if the variant does not exist on this provider.
 */
export function resolveVariant(
  provider: ProviderDefinition,
  variantId: string,
  providerId: string = "unspecified"
): VariantDefinition {
  const variant = provider.variants?.[variantId];
  if (!variant) {
    throw new UnknownVariantError(variantId, providerId);
  }
  return variant;
}

/**
 * Resolves an AgentDefinition by ID.
 * Throws UnknownAgentError if not found.
 */
export function resolveAgent(
  config: RAPclConfig,
  agentId: string
): AgentDefinition {
  const agent = config.agents[agentId];
  if (!agent) {
    throw new UnknownAgentError(agentId);
  }
  return agent;
}

/**
 * Resolves an invocation reference (Agent or Direct Model) into an EffectiveProvider
 * and returns the full resolved invocation context.
 *
 * For an Agent reference "agent:<agent-id>#<variant>", the variant is first
 * looked up among the Agent's own variants (an engine swap: provider, provider
 * variant, access). When it is not an Agent variant it names a variant of the
 * Agent's provider. An Agent variant wins over a provider variant of the same
 * name.
 *
 * Guaranteed invariants:
 * - Provider resolution does NOT mutate stored configuration.
 * - Missing variants explicitly fail.
 * - Runtime overrides take highest precedence: Provider -> Variant -> RuntimeOverrides.
 */
export function resolveInvocation(
  config: RAPclConfig,
  invocation: string | InvocationReference,
  runtimeOverrides?: RuntimeOverrides,
  env?: Record<string, string | undefined>
): ResolvedInvocation {
  const ref =
    typeof invocation === "string" ? parseInvocation(invocation) : invocation;

  if (ref.kind === "agent") {
    // The engine is the provider (with its own variant) plus the access. An
    // Agent variant swaps the engine and keeps the persona; any other variant
    // selects a variant of the Agent's provider. selectAgentEngine() has
    // already verified that the provider and the provider variant exist.
    const engine = selectAgentEngine(config, ref.agentId, ref.variantId);
    const providerDef = resolveProvider(config, engine.providerId);

    // Strip variants map from the base provider for the effective result
    const { variants: _ignoredVariants, ...baseConfig } = providerDef;
    let effective = { ...baseConfig } as Record<string, unknown>;

    if (engine.providerVariant) {
      const variantDef = resolveVariant(
        providerDef,
        engine.providerVariant,
        engine.providerId
      );
      effective = deepMerge(effective, variantDef as Record<string, unknown>);
    }

    if (runtimeOverrides) {
      effective = deepMerge(effective, runtimeOverrides as Record<string, unknown>);
    }

    if (env) {
      effective = interpolateEnvDeep(effective, env);
    }

    const agentDescriptor = getAgent(config, ref.agentId);

    return {
      kind: "agent",
      agent: agentDescriptor,
      provider: effective as EffectiveProvider,
      requestedVariant: ref.variantId,
      providerId: engine.providerId,
      agentVariant: engine.agentVariant,
      providerVariant: engine.providerVariant,
    };
  }

  // Direct Model Reference
  const configuredProvider = config.providers[ref.providerId];
  let effective: Record<string, unknown>;

  if (configuredProvider) {
    const { variants: _ignoredVariants, ...baseConfig } = configuredProvider;
    effective = { ...baseConfig };

    if (ref.variantId) {
      const variantDef = resolveVariant(
        configuredProvider,
        ref.variantId,
        ref.providerId
      );
      effective = deepMerge(effective, variantDef as Record<string, unknown>);
    }

    // Direct model reference explicitly specifies the model ID
    effective.model = ref.modelId;
  } else {
    // Provider not explicitly configured in providers.json
    if (ref.variantId) {
      throw new UnknownVariantError(ref.variantId, ref.providerId);
    }
    effective = {
      type: ref.providerId,
      model: ref.modelId,
    };
  }

  if (runtimeOverrides) {
    effective = deepMerge(effective, runtimeOverrides as Record<string, unknown>);
  }

  if (env) {
    effective = interpolateEnvDeep(effective, env);
  }

  return {
    kind: "direct-model",
    reference: ref,
    provider: effective as EffectiveProvider,
    requestedVariant: ref.variantId,
  };
}
