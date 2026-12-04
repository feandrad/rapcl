import {describe, expect, it} from "vitest";
import {
    AgentAccessNotConfiguredError,
    ConfigValidationError,
    getAgent,
    getAgentAccess,
    InvalidAccessConfigError,
    listAgents,
    loadConfig,
    RAPclConfig,
    resolveInvocation,
    selectAgentEngine,
    UnknownAgentError,
    UnknownProviderError,
    UnknownVariantError,
    validateConfig,
} from "../../src/index.js";

const providers = {
  "local-ollama": {
    type: "openai-compatible",
    model: "qwen",
    timeout: 10,
    variants: {
      high: { model: "qwen-high" },
      big: { model: "qwen-big" },
      shared: { model: "qwen-shared" },
    },
  },
  antigravity: {
    type: "google",
    model: "gemini-flash",
    timeout: 20,
    variants: {
      high: { model: "gemini-neon-high" },
    },
  },
};

const todd = {
  provider: "local-ollama",
  name: "Todd",
  description: "tester",
  instructions: "Act as Todd.",
  capabilities: ["testing"],
  access: { type: "command", command: "codex", args: ["-c", "local"] },
  variants: {
    "agy-neon": {
      provider: "antigravity",
      providerVariant: "high",
      access: { type: "command", command: "agy" },
    },
    "same-engine-other-model": { providerVariant: "big" },
    // Shares its name with a variant of the Agent's provider.
    shared: { provider: "antigravity" },
  },
};

const capabilities = {
  testing: { name: "Testing", description: "Writes and runs tests." },
};

function configWith(agents: Record<string, unknown>): RAPclConfig {
  return loadConfig({
    providers,
    agents: agents as never,
    capabilities,
    validate: false,
  });
}

function toddWithVariants(variants: unknown): RAPclConfig {
  return configWith({ todd: { ...todd, variants } });
}

describe("Agent variants", () => {
  const config = configWith({ todd });

  describe("resolveInvocation", () => {
    it("swaps the engine and keeps the persona", () => {
      const resolved = resolveInvocation(config, "a:todd#agy-neon");

      expect(resolved.kind).toBe("agent");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerId).toBe("antigravity");
      expect(resolved.provider.type).toBe("google");
      expect(resolved.provider.model).toBe("gemini-neon-high");
      expect(resolved.provider.timeout).toBe(20);
      expect(resolved.agentVariant).toBe("agy-neon");
      expect(resolved.providerVariant).toBe("high");
      expect(resolved.requestedVariant).toBe("agy-neon");
      expect(resolved.agent).toEqual(getAgent(config, "todd"));
      expect(resolved.agent.name).toBe("Todd");
      expect(resolved.agent.capabilities.map((capability) => capability.id)).toEqual(["testing"]);
    });

    it("keeps the default engine when no variant is requested", () => {
      const resolved = resolveInvocation(config, "a:todd");

      expect(resolved.kind).toBe("agent");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerId).toBe("local-ollama");
      expect(resolved.provider.model).toBe("qwen");
      expect(resolved.agentVariant).toBeUndefined();
      expect(resolved.providerVariant).toBeUndefined();
    });

    it("inherits the provider and access an Agent variant does not define", () => {
      const resolved = resolveInvocation(config, "a:todd#same-engine-other-model");

      expect(resolved.kind).toBe("agent");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerId).toBe("local-ollama");
      expect(resolved.provider.model).toBe("qwen-big");
      expect(resolved.agentVariant).toBe("same-engine-other-model");
      expect(resolved.providerVariant).toBe("big");
      expect(getAgentAccess(config, "todd", "same-engine-other-model")).toEqual(todd.access);
    });

    it("applies no provider variant when an Agent variant omits providerVariant", () => {
      const resolved = resolveInvocation(config, "a:todd#shared");

      expect(resolved.provider.model).toBe("gemini-flash");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerVariant).toBeUndefined();
    });

    it("still resolves a provider variant when the variant is not an Agent variant", () => {
      const resolved = resolveInvocation(config, "a:todd#high");

      expect(resolved.kind).toBe("agent");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerId).toBe("local-ollama");
      expect(resolved.provider.model).toBe("qwen-high");
      expect(resolved.agentVariant).toBeUndefined();
      expect(resolved.providerVariant).toBe("high");
    });

    it("prefers an Agent variant over a provider variant of the same name", () => {
      const resolved = resolveInvocation(config, "a:todd#shared");

      expect(resolved.kind).toBe("agent");
      if (resolved.kind !== "agent") return;
      expect(resolved.providerId).toBe("antigravity");
      expect(resolved.agentVariant).toBe("shared");
      expect(resolved.provider.model).not.toBe("qwen-shared");
    });

    it("applies runtime overrides on top of the Agent variant's engine", () => {
      const resolved = resolveInvocation(config, "a:todd#agy-neon", { timeout: 99 });

      expect(resolved.provider.timeout).toBe(99);
      expect(resolved.provider.model).toBe("gemini-neon-high");
    });

    it("names the Agent's variants when the variant is unknown", () => {
      let caught: unknown;
      try {
        resolveInvocation(config, "a:todd#nope");
      } catch (err: unknown) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(UnknownVariantError);
      const error = caught as UnknownVariantError;
      expect(error.code).toBe("UNKNOWN_VARIANT");
      expect(error.providerId).toBe("local-ollama");
      expect(error.message).toContain("agy-neon");
      expect(error.message).toContain("same-engine-other-model");
      expect(error.agent?.variants).toEqual(["agy-neon", "same-engine-other-model", "shared"]);
    });

    it("keeps the unknown-variant message unchanged for an Agent without variants", () => {
      const plain = configWith({ todd: { ...todd, variants: undefined } });

      expect(() => resolveInvocation(plain, "a:todd#nope")).toThrow(
        'Variant "nope" does not exist on provider "local-ollama".'
      );
      expect(() => resolveInvocation(plain, "a:todd#nope")).not.toThrow(/declares variants/);
    });

    it("fails with UnknownProviderError when an Agent variant names a missing provider", () => {
      const broken = toddWithVariants({ x: { provider: "missing" } });

      expect(() => resolveInvocation(broken, "a:todd#x")).toThrow(UnknownProviderError);
      // The default engine is unaffected.
      expect(resolveInvocation(broken, "a:todd").provider.model).toBe("qwen");
    });

    it("fails with UnknownVariantError when an Agent variant names a missing provider variant", () => {
      const broken = toddWithVariants({ x: { provider: "antigravity", providerVariant: "big" } });

      expect(() => resolveInvocation(broken, "a:todd#x")).toThrow(UnknownVariantError);
    });

    it.each([
      ["not an object", "x"],
      ["an array", [{ provider: "antigravity" }]],
      ["a variant that is not an object", { x: "antigravity" }],
      ["a variant id that is not kebab-case", { Bad_Id: { provider: "antigravity" } }],
      ["a provider that is not kebab-case", { x: { provider: "Not Kebab" } }],
      ["a provider that is not a string", { x: { provider: 7 } }],
      ["a providerVariant that is not kebab-case", { x: { providerVariant: "No Good" } }],
    ])("rejects an invalid declaration: %s", (_name, variants) => {
      const broken = toddWithVariants(variants);

      expect(() => resolveInvocation(broken, "a:todd#x")).toThrow(ConfigValidationError);
      // An invalid declaration fails every resolution of that Agent.
      expect(() => resolveInvocation(broken, "a:todd")).toThrow(ConfigValidationError);
    });

    it("does not treat inherited object properties as Agent variants", () => {
      const resolved = () => resolveInvocation(config, "a:todd#constructor");

      expect(resolved).toThrow(UnknownVariantError);
    });

    it("leaves stored configuration untouched", () => {
      const before = JSON.stringify(config);

      resolveInvocation(config, "a:todd#agy-neon", { timeout: 1 });

      expect(JSON.stringify(config)).toBe(before);
    });

    it("does not apply Agent variants to direct model references", () => {
      expect(() => resolveInvocation(config, "local-ollama/qwen#agy-neon")).toThrow(
        UnknownVariantError
      );
    });
  });

  describe("selectAgentEngine and getAgentAccess", () => {
    it("returns the engine of an Agent variant", () => {
      expect(selectAgentEngine(config, "todd", "agy-neon")).toEqual({
        providerId: "antigravity",
        providerVariant: "high",
        agentVariant: "agy-neon",
        access: { type: "command", command: "agy" },
      });
    });

    it("returns the default engine without a variant", () => {
      expect(selectAgentEngine(config, "todd")).toEqual({
        providerId: "local-ollama",
        providerVariant: undefined,
        access: todd.access,
      });
    });

    it("returns the access of the Agent variant", () => {
      expect(getAgentAccess(config, "todd", "agy-neon")).toEqual({ type: "command", command: "agy" });
      expect(getAgentAccess(config, "todd")).toEqual(todd.access);
    });

    it("returns the Agent's access for a provider variant", () => {
      expect(getAgentAccess(config, "todd", "high")).toEqual(todd.access);
    });

    it("fails explicitly for an unknown variant", () => {
      expect(() => getAgentAccess(config, "todd", "nope")).toThrow(UnknownVariantError);
    });

    it("fails when neither the Agent variant nor the Agent defines access", () => {
      const noAccess = configWith({
        todd: { ...todd, access: undefined, variants: { x: { provider: "antigravity" } } },
      });

      expect(() => getAgentAccess(noAccess, "todd", "x")).toThrow(AgentAccessNotConfiguredError);
    });

    it("rejects an invalid access on an Agent variant", () => {
      const broken = toddWithVariants({ x: { access: { type: "command" } } });

      expect(() => getAgentAccess(broken, "todd", "x")).toThrow(/non-empty "command"/);
    });

    it("rejects an explicit null access instead of inheriting the Agent's adapter", () => {
      const broken = toddWithVariants({ x: { access: null } });
      expect(() => getAgentAccess(broken, "todd", "x")).toThrow(InvalidAccessConfigError);
    });

    it("looks up Agent and Provider identifiers only in the actual configuration", () => {
      expect(() => getAgentAccess(config, "constructor")).toThrow(UnknownAgentError);
      const broken = toddWithVariants({ x: { provider: "constructor" } });
      expect(() => getAgentAccess(broken, "todd", "x")).toThrow(UnknownProviderError);
    });
  });

  describe("discovery isolation", () => {
    it("never exposes Agent variants, their providers, or their access", () => {
      const serialized = JSON.stringify([getAgent(config, "todd"), listAgents(config)]);

      expect(serialized).not.toContain("variants");
      expect(serialized).not.toContain("agy");
      expect(serialized).not.toContain("antigravity");
    });
  });

  describe("validateConfig", () => {
    it("accepts valid Agent variants", () => {
      const result = validateConfig(config);

      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });

    it("accepts an Agent variant that swaps nothing", () => {
      expect(validateConfig(toddWithVariants({ same: {} })).valid).toBe(true);
    });

    it.each([
      ["variants that are not an object", "x", /"variants" must be an object/],
      ["a variant that is not an object", { x: "antigravity" }, /Variant "x" on agent "todd" must be an object/],
      ["a variant id that is not kebab-case", { Bad_Id: {} }, /Variant "Bad_Id" on agent "todd" must have a kebab-case identifier/],
      ["an unknown key", { x: { acess: {} } }, /unsupported field "acess"/],
      ["a persona field", { x: { instructions: "Act as someone else." } }, /unsupported field "instructions"/],
      ["nested variants", { x: { variants: {} } }, /illegally defines nested variants/],
      ["a provider that is not kebab-case", { x: { provider: "Not Kebab" } }, /field "provider" must be a kebab-case identifier/],
      ["an empty provider", { x: { provider: "" } }, /field "provider" must be a kebab-case identifier/],
      ["an unknown provider", { x: { provider: "missing" } }, /references provider "missing", which does not exist/],
      ["a providerVariant that is not kebab-case", { x: { providerVariant: "No Good" } }, /field "providerVariant" must be a kebab-case identifier/],
      ["a null providerVariant", { x: { providerVariant: null } }, /field "providerVariant" must be a kebab-case identifier/],
      ["a providerVariant missing on the Agent's provider", { x: { providerVariant: "ultra" } }, /references variant "ultra", which does not exist on provider "local-ollama"/],
      ["a providerVariant missing on the variant's own provider", { x: { provider: "antigravity", providerVariant: "big" } }, /references variant "big", which does not exist on provider "antigravity"/],
      ["an invalid access", { x: { access: { type: "command" } } }, /Variant "x" on agent "todd" command access requires a non-empty "command" string/],
      ["a lifecycle property in access", { x: { access: { type: "command", command: "agy", pid: 1 } } }, /Variant "x" on agent "todd" access configuration illegally defines runtime lifecycle property "pid"/],
    ])("rejects %s", (_name, variants, expected) => {
      const result = validateConfig(toddWithVariants(variants));

      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(expected);
    });

    it("does not check a providerVariant against an unknown provider", () => {
      const result = validateConfig(toddWithVariants({ x: { provider: "missing", providerVariant: "high" } }));

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatch(/references provider "missing"/);
    });

    it("still forbids Agent inheritance", () => {
      const inheritance = "ext" + "ends";
      const result = validateConfig(configWith({ todd: { ...todd, [inheritance]: "other" } }));

      expect(result.valid).toBe(false);
      expect(result.errors.join("\n")).toMatch(/Agent inheritance is forbidden/);
    });
  });
});
