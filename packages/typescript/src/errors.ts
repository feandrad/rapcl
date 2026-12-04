/**
 * Structured typed error classes for RAPcl.
 */

export class RAPclError extends Error {
  public readonly code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class MalformedInvocationError extends RAPclError {
  constructor(message: string, public readonly reference?: string) {
    super(message, "MALFORMED_INVOCATION");
  }
}

export class UnknownAgentError extends RAPclError {
  constructor(public readonly agentId: string) {
    super(`Agent "${agentId}" is not defined in configuration.`, "UNKNOWN_AGENT");
  }
}

export class UnknownProviderError extends RAPclError {
  constructor(public readonly providerId: string) {
    super(`Provider "${providerId}" is not defined in configuration.`, "UNKNOWN_PROVIDER");
  }
}

export class UnknownCapabilityError extends RAPclError {
  constructor(public readonly capabilityId: string, public readonly agentId?: string) {
    const detail = agentId ? ` referenced by agent "${agentId}"` : "";
    super(`Capability "${capabilityId}"${detail} is not defined in capabilities.json.`, "UNKNOWN_CAPABILITY");
  }
}

export interface UnknownVariantAgentContext {
  /** The Agent whose reference requested the variant. */
  readonly agentId: string;
  /** The Agent variants that Agent declares (may be empty). */
  readonly variants: readonly string[];
}

export class UnknownVariantError extends RAPclError {
  constructor(
    public readonly variantId: string,
    public readonly providerId: string,
    public readonly agent?: UnknownVariantAgentContext
  ) {
    const declared =
      agent && agent.variants.length > 0
        ? ` (Agent "${agent.agentId}" declares variants ${agent.variants.join(", ")})`
        : "";
    super(
      `Variant "${variantId}" does not exist on provider "${providerId}".${declared}`,
      "UNKNOWN_VARIANT"
    );
  }
}

export class ConfigValidationError extends RAPclError {
  constructor(public readonly validationErrors: readonly string[]) {
    super(
      `RAPcl configuration validation failed:\n  - ${validationErrors.join("\n  - ")}`,
      "CONFIG_VALIDATION_ERROR"
    );
  }
}

export class CatalogError extends RAPclError {
  constructor(message: string, public readonly details?: unknown) {
    super(message, "CATALOG_ERROR");
  }
}

export class AgentAccessNotConfiguredError extends RAPclError {
  constructor(public readonly agentId: string) {
    super(
      `Agent "${agentId}" does not have an access adapter configured.`,
      "AGENT_ACCESS_NOT_CONFIGURED"
    );
  }
}

export class InvalidAccessConfigError extends RAPclError {
  constructor(public readonly agentId: string, message: string) {
    super(
      `Invalid access configuration for agent "${agentId}": ${message}`,
      "INVALID_ACCESS_CONFIG"
    );
  }
}

