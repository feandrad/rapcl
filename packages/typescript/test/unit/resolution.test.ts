import {describe, expect, it} from "vitest";
import {
    loadConfig,
    RAPclConfig,
    resolveAgent,
    resolveInvocation,
    resolveProvider,
    resolveVariant,
    UnknownAgentError,
    UnknownProviderError,
    UnknownVariantError,
} from "../../src/index.js";

describe("Resolution Invariants and Execution Logic", () => {
  const sampleConfig: RAPclConfig = loadConfig({
    providers: {
      "provider-a": {
        type: "openai",
        model: "gpt-5.6",
        apiKey: "${OPENAI_KEY}",
        timeout: 300,
        options: { effort: "standard", retries: 3 },
        variants: {
          high: {
            timeout: 600,
            options: { effort: "high" },
          },
          fast: {
            timeout: 60,
            options: { effort: "low" },
          },
        },
      },
      "provider-b": {
        type: "anthropic",
        model: "claude-sonnet-4.5",
        timeout: 200,
        variants: {
          high: {
            timeout: 800,
            thinking: true,
          },
        },
      },
    },
    agents: {
      sentinel: {
        provider: "provider-a",
        name: "Sentinel",
        description: "Monitoring agent.",
      },
      oracle: {
        provider: "provider-b",
        name: "Oracle",
        description: "Reasoning agent.",
      },
    },
    capabilities: {},
    validate: false,
  });

  describe("resolveProvider and resolveVariant", () => {
    it("resolves existing provider", () => {
      const provider = resolveProvider(sampleConfig, "provider-a");
      expect(provider.type).toBe("openai");
      expect(provider.model).toBe("gpt-5.6");
    });

    it("throws UnknownProviderError on non-existent provider", () => {
      expect(() => resolveProvider(sampleConfig, "non-existent")).toThrow(UnknownProviderError);
    });

    it("resolves existing variant on provider", () => {
      const provider = resolveProvider(sampleConfig, "provider-a");
      const variant = resolveVariant(provider, "high", "provider-a");
      expect(variant.timeout).toBe(600);
    });

    it("throws UnknownVariantError on non-existent variant", () => {
      const provider = resolveProvider(sampleConfig, "provider-a");
      expect(() => resolveVariant(provider, "non-existent", "provider-a")).toThrow(
        UnknownVariantError
      );
    });

    it("supports repeated variant names in different providers independently", () => {
      const providerA = resolveProvider(sampleConfig, "provider-a");
      const providerB = resolveProvider(sampleConfig, "provider-b");

      const variantA = resolveVariant(providerA, "high", "provider-a");
      const variantB = resolveVariant(providerB, "high", "provider-b");

      expect(variantA.timeout).toBe(600);
      expect(variantB.timeout).toBe(800);
      expect(variantB.thinking).toBe(true);
    });
  });

  describe("resolveAgent", () => {
    it("resolves existing agent", () => {
      const agent = resolveAgent(sampleConfig, "sentinel");
      expect(agent.name).toBe("Sentinel");
      expect(agent.provider).toBe("provider-a");
    });

    it("throws UnknownAgentError on non-existent agent", () => {
      expect(() => resolveAgent(sampleConfig, "unknown-agent")).toThrow(UnknownAgentError);
    });
  });

  describe("resolveInvocation - Precedence & Immutability", () => {
    it("resolves agent reference with full precedence: Provider -> Variant -> RuntimeOverrides", () => {
      const resolved = resolveInvocation(
        sampleConfig,
        "agent:sentinel#high",
        {
          timeout: 999, // Overrides Variant (600) and Provider (300)
          customRuntime: "runtime-val",
        }
      );

      expect(resolved.kind).toBe("agent");
      if (resolved.kind === "agent") {
        expect(resolved.agent.id).toBe("sentinel");
        expect(resolved.provider.type).toBe("openai");
        expect(resolved.provider.model).toBe("gpt-5.6");
        expect(resolved.provider.timeout).toBe(999);
        expect((resolved.provider.options as Record<string, unknown>).effort).toBe("high");
        expect((resolved.provider.options as Record<string, unknown>).retries).toBe(3);
        expect(resolved.provider.customRuntime).toBe("runtime-val");
      }
    });

    it("interpolates environment variables when env is supplied", () => {
      const resolved = resolveInvocation(
        sampleConfig,
        "agent:sentinel",
        undefined,
        { OPENAI_KEY: "test-interpolated-secret-123" }
      );

      expect(resolved.provider.apiKey).toBe("test-interpolated-secret-123");
    });

    it("leaves base config untouched after resolution (immutability check)", () => {
      const configBefore = JSON.stringify(sampleConfig);

      resolveInvocation(sampleConfig, "agent:sentinel#high", {
        timeout: 9999,
        options: { effort: "overridden" },
      });

      const configAfter = JSON.stringify(sampleConfig);
      expect(configAfter).toBe(configBefore);
    });

    it("resolves direct model invocation against configured provider", () => {
      const resolved = resolveInvocation(
        sampleConfig,
        "provider-a/custom-model-id#fast"
      );

      expect(resolved.kind).toBe("direct-model");
      expect(resolved.provider.type).toBe("openai");
      expect(resolved.provider.model).toBe("custom-model-id");
      expect(resolved.provider.timeout).toBe(60);
    });

    it("resolves direct model invocation for unconfigured provider", () => {
      const resolved = resolveInvocation(
        sampleConfig,
        "ollama/llama3.3"
      );

      expect(resolved.kind).toBe("direct-model");
      expect(resolved.provider.type).toBe("ollama");
      expect(resolved.provider.model).toBe("llama3.3");
    });

    it("throws UnknownVariantError when variant requested on unconfigured provider", () => {
      expect(() =>
        resolveInvocation(sampleConfig, "ollama/llama3.3#high")
      ).toThrow(UnknownVariantError);
    });
  });
});
