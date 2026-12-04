import {
  AgentAccessDefinition,
  AgentDescriptor,
  CapabilityDescriptor,
  HarnessDefinition,
  RAPclConfig,
} from "./types.js";
import {
  AgentAccessNotConfiguredError,
  InvalidAccessConfigError,
  UnknownAgentError,
  UnknownCapabilityError,
} from "./errors.js";
import {pickAgentEngine, selectAgentEngine} from "./engine.js";

/**
 * Returns a materialized CapabilityDescriptor for a given capability ID.
 */
export function getCapability(
  config: RAPclConfig,
  capabilityId: string
): CapabilityDescriptor {
  const capDef = config.capabilities[capabilityId];
  if (!capDef) {
    throw new UnknownCapabilityError(capabilityId);
  }
  return {
    id: capabilityId,
    name: capDef.name,
    description: capDef.description,
  };
}

/**
 * Lists all global capabilities as materialized descriptors.
 */
export function listCapabilities(config: RAPclConfig): CapabilityDescriptor[] {
  return Object.keys(config.capabilities).map((id) =>
    getCapability(config, id)
  );
}

/**
 * Returns a materialized AgentDescriptor for a given agent ID.
 * Capabilities are fully materialized from capabilities.json.
 * Provider secrets and inference configurations are never exposed.
 */
export function getAgent(config: RAPclConfig, agentId: string): AgentDescriptor {
  const agentDef = config.agents[agentId];
  if (!agentDef) {
    throw new UnknownAgentError(agentId);
  }

  const materializedCapabilities: CapabilityDescriptor[] = [];
  if (agentDef.capabilities) {
    for (const capId of agentDef.capabilities) {
      const capDef = config.capabilities[capId];
      if (!capDef) {
        throw new UnknownCapabilityError(capId, agentId);
      }
      materializedCapabilities.push({
        id: capId,
        name: capDef.name,
        description: capDef.description,
      });
    }
  }

  return {
    id: agentId,
    name: agentDef.name,
    description: agentDef.description,
    capabilities: materializedCapabilities,
  };
}

/**
 * Lists all configured agents as materialized descriptors for consumers.
 */
export function listAgents(config: RAPclConfig): AgentDescriptor[] {
  return Object.keys(config.agents).map((id) => getAgent(config, id));
}

const FORBIDDEN_LIFECYCLE_KEYS = [
  "restart",
  "pid",
  "container",
  "supervision",
  "loop",
  "schedule",
  "autoRestart",
  "status",
] as const;

/**
 * Resolves the raw access definition for an agent.
 * Access adapter configurations are strictly private to trusted callers
 * and are never exposed via listAgents() or getAgent().
 *
 * With a variantId, the access of that variant's engine is returned: an Agent
 * variant's own "access" when it defines one, else the Agent's. A variant that
 * is not an Agent variant names a variant of the Agent's provider; provider
 * variants never change the access, so the Agent's access is returned after the
 * variant is verified to exist. An unknown variant throws UnknownVariantError.
 */
export function getAgentAccess(
  config: RAPclConfig,
  agentId: string,
  variantId?: string
): AgentAccessDefinition {
  const engine = variantId
    ? selectAgentEngine(config, agentId, variantId)
    : pickAgentEngine(config, agentId);

  if (engine.access === undefined) {
    throw new AgentAccessNotConfiguredError(agentId);
  }

  const access = engine.access;
  if (typeof access !== "object" || access === null || Array.isArray(access)) {
    throw new InvalidAccessConfigError(agentId, "Access configuration must be an object.");
  }

  for (const key of FORBIDDEN_LIFECYCLE_KEYS) {
    if (key in access) {
      throw new InvalidAccessConfigError(
        agentId,
        `Access configuration illegally defines runtime lifecycle property "${key}". RAPcl does not manage execution lifecycles.`
      );
    }
  }

  const validTypes = ["command", "http", "socket", "custom"];
  if (!access.type || typeof access.type !== "string" || !validTypes.includes(access.type)) {
    throw new InvalidAccessConfigError(
      agentId,
      `Unsupported access type "${(access as { type?: unknown }).type}". Supported types are: ${validTypes.join(", ")}.`
    );
  }

  switch (access.type) {
    case "command": {
      if (!access.command || typeof access.command !== "string" || access.command.trim() === "") {
        throw new InvalidAccessConfigError(agentId, 'Command access requires a non-empty "command" string.');
      }
      if ("args" in access && access.args !== undefined) {
        if (!Array.isArray(access.args) || !access.args.every((arg) => typeof arg === "string")) {
          throw new InvalidAccessConfigError(agentId, 'Command access "args" must be an array of strings.');
        }
      }
      break;
    }
    case "http": {
      if (!access.endpoint || typeof access.endpoint !== "string" || access.endpoint.trim() === "") {
        throw new InvalidAccessConfigError(agentId, 'HTTP access requires a non-empty "endpoint" string.');
      }
      break;
    }
    case "socket": {
      if (!access.path || typeof access.path !== "string" || access.path.trim() === "") {
        throw new InvalidAccessConfigError(agentId, 'Socket access requires a non-empty "path" string.');
      }
      break;
    }
    case "custom": {
      if (!access.adapter || typeof access.adapter !== "string" || access.adapter.trim() === "") {
        throw new InvalidAccessConfigError(agentId, 'Custom access requires a non-empty "adapter" string.');
      }
      if ("config" in access && access.config !== undefined) {
        if (typeof access.config !== "object" || access.config === null || Array.isArray(access.config)) {
          throw new InvalidAccessConfigError(agentId, 'Custom access "config" must be an object.');
        }
      }
      break;
    }
  }

  return access;
}

/**
 * Returns a HarnessDefinition for a given harness ID, or undefined if not found.
 */
export function getHarness(
  config: RAPclConfig,
  harnessId: string
): HarnessDefinition | undefined {
  return config.harnesses?.[harnessId];
}

/**
 * Lists all registered harnesses.
 */
export function listHarnesses(
  config: RAPclConfig
): Array<{ readonly id: string } & HarnessDefinition> {
  if (!config.harnesses) {
    return [];
  }
  return Object.entries(config.harnesses).map(([id, def]) => ({
    id,
    ...def,
  }));
}

