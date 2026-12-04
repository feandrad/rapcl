import {AgentDefinition, RAPclConfig} from "./types.js";
import {ConfigValidationError} from "./errors.js";
import {AGENT_VARIANT_FIELDS, agentVariantDeclarationErrors} from "./engine.js";

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
}

const KEBAB_CASE_RECOMMENDED = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/**
 * Validates one access definition. `owner` names what declares it, such as
 * `Agent "x"` or `Variant "v" on agent "x"`.
 */
function validateAccess(owner: string, accessValue: unknown, errors: string[]): void {
  if (typeof accessValue !== "object" || accessValue === null || Array.isArray(accessValue)) {
    errors.push(`${owner} access configuration must be an object.`);
  } else {
    const access = accessValue as Record<string, unknown>;
    const forbiddenLifecycleKeys = [
      "restart",
      "pid",
      "container",
      "supervision",
      "loop",
      "schedule",
      "autoRestart",
      "status",
    ];
    for (const key of forbiddenLifecycleKeys) {
      if (key in access) {
        errors.push(
          `${owner} access configuration illegally defines runtime lifecycle property "${key}". RAPcl does not manage execution lifecycles.`
        );
      }
    }

    const validTypes = ["command", "http", "socket", "custom"];
    if (!access.type || typeof access.type !== "string" || !validTypes.includes(access.type)) {
      errors.push(
        `${owner} access configuration has invalid or missing "type". Must be one of: ${validTypes.join(", ")}.`
      );
    } else {
      switch (access.type) {
        case "command":
          if (!access.command || typeof access.command !== "string" || (access.command as string).trim() === "") {
            errors.push(`${owner} command access requires a non-empty "command" string.`);
          }
          if ("args" in access && access.args !== undefined) {
            if (!Array.isArray(access.args) || !access.args.every((a) => typeof a === "string")) {
              errors.push(`${owner} command access "args" must be an array of strings.`);
            }
          }
          break;
        case "http":
          if (!access.endpoint || typeof access.endpoint !== "string" || (access.endpoint as string).trim() === "") {
            errors.push(`${owner} http access requires a non-empty "endpoint" string.`);
          }
          break;
        case "socket":
          if (!access.path || typeof access.path !== "string" || (access.path as string).trim() === "") {
            errors.push(`${owner} socket access requires a non-empty "path" string.`);
          }
          break;
        case "custom":
          if (!access.adapter || typeof access.adapter !== "string" || (access.adapter as string).trim() === "") {
            errors.push(`${owner} custom access requires a non-empty "adapter" string.`);
          }
          if ("config" in access && access.config !== undefined) {
            if (typeof access.config !== "object" || access.config === null || Array.isArray(access.config)) {
              errors.push(`${owner} custom access "config" must be an object.`);
            }
          }
          break;
      }
    }
  }
}

/**
 * Validates the Agent variants of one Agent. An Agent variant swaps only the
 * engine (provider, provider variant, access), so any other field is rejected:
 * the persona is always inherited from the Agent, and variants cannot nest.
 */
function validateAgentVariants(
  agentId: string,
  agentDef: AgentDefinition,
  providers: RAPclConfig["providers"],
  errors: string[]
): void {
  const declared: unknown = agentDef.variants;
  if (declared === undefined) {
    return;
  }
  if (typeof declared !== "object" || declared === null || Array.isArray(declared)) {
    errors.push(`Agent "${agentId}" field "variants" must be an object of Agent variants.`);
    return;
  }

  errors.push(...agentVariantDeclarationErrors(agentId, declared));

  for (const [variantId, variantValue] of Object.entries(declared)) {
    if (typeof variantValue !== "object" || variantValue === null || Array.isArray(variantValue)) {
      continue; // Already reported by agentVariantDeclarationErrors().
    }
    const label = `Variant "${variantId}" on agent "${agentId}"`;
    const variant = variantValue as Record<string, unknown>;

    for (const key of Object.keys(variant)) {
      if (key === "variants") {
        errors.push(`${label} illegally defines nested variants. Agent variants cannot be nested.`);
      } else if (!AGENT_VARIANT_FIELDS.includes(key)) {
        errors.push(
          `${label} defines unsupported field "${key}". An Agent variant swaps only the engine: ${AGENT_VARIANT_FIELDS.join(", ")}.`
        );
      }
    }

    // The provider variant is looked up in the provider this Agent variant
    // resolves to: its own "provider", else the Agent's.
    //
    // agentVariantDeclarationErrors() has already reported a malformed
    // "provider" or "providerVariant", except null and "": resolvers read those
    // as absent, strict validation does not.
    let engineProviderId: string | undefined =
      typeof agentDef.provider === "string" ? agentDef.provider : undefined;
    if ("provider" in variant) {
      engineProviderId = undefined;
      if (typeof variant.provider !== "string" || !KEBAB_CASE_RECOMMENDED.test(variant.provider)) {
        if (variant.provider === null || variant.provider === "") {
          errors.push(`${label} field "provider" must be a kebab-case identifier.`);
        }
      } else if (!providers[variant.provider]) {
        // Cross-file reference: agent variant -> provider
        errors.push(
          `${label} references provider "${variant.provider}", which does not exist in providers configuration.`
        );
      } else {
        engineProviderId = variant.provider;
      }
    }

    if ("providerVariant" in variant) {
      const providerVariant = variant.providerVariant;
      if (typeof providerVariant !== "string" || !KEBAB_CASE_RECOMMENDED.test(providerVariant)) {
        if (providerVariant === null || providerVariant === "") {
          errors.push(`${label} field "providerVariant" must be a kebab-case identifier.`);
        }
      } else if (engineProviderId !== undefined && providers[engineProviderId]) {
        const providerVariants: unknown = providers[engineProviderId]?.variants;
        const exists =
          typeof providerVariants === "object" &&
          providerVariants !== null &&
          Object.prototype.hasOwnProperty.call(providerVariants, providerVariant);
        if (!exists) {
          // Cross-file reference: agent variant -> provider variant
          errors.push(
            `${label} references variant "${providerVariant}", which does not exist on provider "${engineProviderId}".`
          );
        }
      }
    }

    if ("access" in variant) {
      validateAccess(label, variant.access, errors);
    }
  }
}

/**
 * Performs comprehensive semantic validation of RAPcl configuration,
 * verifying cross-file referential integrity and architectural invariants.
 */
export function validateConfig(config: RAPclConfig): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const providers = config.providers || {};
  const agents = config.agents || {};
  const capabilities = config.capabilities || {};
  const localModels = config.localModels || {};

  // Validate Providers
  for (const [providerId, provider] of Object.entries(providers)) {
    if (!KEBAB_CASE_RECOMMENDED.test(providerId)) {
      warnings.push(
        `Provider ID "${providerId}" is not recommended kebab-case (^[a-z0-9]+(-[a-z0-9]+)*$).`
      );
    }

    if (!provider.type || typeof provider.type !== "string") {
      errors.push(`Provider "${providerId}" is missing required field "type".`);
    }

    if (!provider.model || typeof provider.model !== "string") {
      errors.push(`Provider "${providerId}" is missing required field "model".`);
    }

    if (provider.variants && typeof provider.variants === "object") {
      for (const [variantId, variantDef] of Object.entries(provider.variants)) {
        if (!KEBAB_CASE_RECOMMENDED.test(variantId)) {
          warnings.push(
            `Variant ID "${variantId}" in provider "${providerId}" is not recommended kebab-case.`
          );
        }

        if (variantDef && typeof variantDef === "object" && "variants" in variantDef) {
          errors.push(
            `Variant "${variantId}" on provider "${providerId}" illegally defines nested variants. Variants cannot be nested.`
          );
        }
      }
    }
  }

  // Validate Capabilities
  for (const [capabilityId, capDef] of Object.entries(capabilities)) {
    if (!KEBAB_CASE_RECOMMENDED.test(capabilityId)) {
      warnings.push(
        `Capability ID "${capabilityId}" is not recommended kebab-case.`
      );
    }

    if (!capDef.name || typeof capDef.name !== "string") {
      errors.push(`Capability "${capabilityId}" is missing required field "name".`);
    }

    if (!capDef.description || typeof capDef.description !== "string") {
      errors.push(`Capability "${capabilityId}" is missing required field "description".`);
    }

    if ("extends" in (capDef as Record<string, unknown>)) {
      errors.push(`Capability "${capabilityId}" illegally defines "extends". Capability inheritance is forbidden.`);
    }

    if ("variants" in (capDef as Record<string, unknown>)) {
      errors.push(`Capability "${capabilityId}" illegally defines "variants". Capability variants are forbidden.`);
    }
  }

  // Validate Agents and Cross-file References
  for (const [agentId, agentDef] of Object.entries(agents)) {
    if (!KEBAB_CASE_RECOMMENDED.test(agentId)) {
      warnings.push(`Agent ID "${agentId}" is not recommended kebab-case.`);
    }

    if (!agentDef.name || typeof agentDef.name !== "string") {
      errors.push(`Agent "${agentId}" is missing required field "name".`);
    }

    if (!agentDef.description || typeof agentDef.description !== "string") {
      errors.push(`Agent "${agentId}" is missing required field "description".`);
    }

    if (!agentDef.provider || typeof agentDef.provider !== "string") {
      errors.push(`Agent "${agentId}" is missing required field "provider".`);
    } else if (!providers[agentDef.provider]) {
      // Cross-file reference: agent -> provider
      errors.push(
        `Agent "${agentId}" references provider "${agentDef.provider}", which does not exist in providers configuration.`
      );
    }

    if ("extends" in (agentDef as Record<string, unknown>)) {
      errors.push(`Agent "${agentId}" illegally defines "extends". Agent inheritance is forbidden.`);
    }

    if (agentDef.capabilities && Array.isArray(agentDef.capabilities)) {
      for (const capId of agentDef.capabilities) {
        if (!capabilities[capId]) {
          // Cross-file reference: agent -> capability
          errors.push(
            `Agent "${agentId}" references capability "${capId}", which does not exist in capabilities configuration.`
          );
        }
      }
    }

    if (agentDef.access !== undefined) {
      validateAccess(`Agent "${agentId}"`, agentDef.access, errors);
    }

    validateAgentVariants(agentId, agentDef, providers, errors);
  }

  // Validate local model metadata
  for (const [modelId, meta] of Object.entries(localModels)) {
    if (!modelId || modelId.trim().length === 0) {
      errors.push("Local model metadata contains an empty model identifier.");
    }
    if (meta && typeof meta !== "object") {
      errors.push(`Local model metadata for "${modelId}" must be an object.`);
    }
  }

  // Validate harnesses
  const harnesses = config.harnesses || {};
  for (const [harnessId, harnessDef] of Object.entries(harnesses)) {
    if (!KEBAB_CASE_RECOMMENDED.test(harnessId)) {
      warnings.push(`Harness ID "${harnessId}" is not recommended kebab-case.`);
    }
    if (!harnessDef || typeof harnessDef !== "object") {
      errors.push(`Harness "${harnessId}" must be an object.`);
      continue;
    }
    if (!harnessDef.command || typeof harnessDef.command !== "string") {
      errors.push(`Harness "${harnessId}" is missing required field "command".`);
    }
    if (harnessDef.platforms && typeof harnessDef.platforms === "object") {
      for (const [platform, pCall] of Object.entries(harnessDef.platforms)) {
        if (!pCall || typeof pCall !== "object") {
          errors.push(`Harness "${harnessId}" platform "${platform}" must be an object.`);
        } else if (!pCall.command || typeof pCall.command !== "string") {
          errors.push(`Harness "${harnessId}" platform "${platform}" is missing required field "command".`);
        } else if (pCall.args && (!Array.isArray(pCall.args) || !pCall.args.every((a) => typeof a === "string"))) {
          errors.push(`Harness "${harnessId}" platform "${platform}" args must be an array of strings.`);
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Asserts that the configuration is semantically valid.
 * Throws ConfigValidationError if any validation errors are detected.
 */
export function assertValidConfig(config: RAPclConfig): void {
  const result = validateConfig(config);
  if (!result.valid) {
    throw new ConfigValidationError(result.errors);
  }
}
