import {describe, expect, it} from "vitest";
import {MalformedInvocationError, normalizeInvocation, parseInvocation,} from "../../src/index.js";

describe("Invocation Parser & Normalizer", () => {
  describe("normalizeInvocation", () => {
    it("normalizes shorthand 'a:' to 'agent:'", () => {
      expect(normalizeInvocation("a:sentinel")).toBe("agent:sentinel");
      expect(normalizeInvocation("a:sentinel#high")).toBe("agent:sentinel#high");
      expect(normalizeInvocation("a:review-agent#fast")).toBe("agent:review-agent#fast");
    });

    it("preserves canonical 'agent:' references", () => {
      expect(normalizeInvocation("agent:sentinel")).toBe("agent:sentinel");
      expect(normalizeInvocation("agent:sentinel#high")).toBe("agent:sentinel#high");
    });

    it("preserves direct model references", () => {
      expect(normalizeInvocation("openai/gpt-5.6")).toBe("openai/gpt-5.6");
      expect(normalizeInvocation("openai/gpt-5.6#high")).toBe("openai/gpt-5.6#high");
      expect(normalizeInvocation("openrouter/anthropic/claude-sonnet-4.5#high")).toBe(
        "openrouter/anthropic/claude-sonnet-4.5#high"
      );
    });

    it("trims surrounding whitespace", () => {
      expect(normalizeInvocation("  a:sentinel#fast  ")).toBe("agent:sentinel#fast");
    });
  });

  describe("parseInvocation - Agent references", () => {
    it("parses canonical agent reference without variant", () => {
      const ref = parseInvocation("agent:sentinel");
      expect(ref.kind).toBe("agent");
      if (ref.kind === "agent") {
        expect(ref.agentId).toBe("sentinel");
        expect(ref.variantId).toBeUndefined();
        expect(ref.canonical).toBe("agent:sentinel");
        expect(ref.raw).toBe("agent:sentinel");
      }
    });

    it("parses canonical agent reference with variant", () => {
      const ref = parseInvocation("agent:sentinel#high");
      expect(ref.kind).toBe("agent");
      if (ref.kind === "agent") {
        expect(ref.agentId).toBe("sentinel");
        expect(ref.variantId).toBe("high");
        expect(ref.canonical).toBe("agent:sentinel#high");
      }
    });

    it("parses shorthand agent reference and normalizes canonical property", () => {
      const ref = parseInvocation("a:sentinel#fast");
      expect(ref.kind).toBe("agent");
      if (ref.kind === "agent") {
        expect(ref.agentId).toBe("sentinel");
        expect(ref.variantId).toBe("fast");
        expect(ref.canonical).toBe("agent:sentinel#fast");
        expect(ref.raw).toBe("a:sentinel#fast");
      }
    });
  });

  describe("parseInvocation - Direct model references", () => {
    it("parses direct provider/model reference without variant", () => {
      const ref = parseInvocation("openai/gpt-5.6");
      expect(ref.kind).toBe("direct-model");
      if (ref.kind === "direct-model") {
        expect(ref.providerId).toBe("openai");
        expect(ref.modelId).toBe("gpt-5.6");
        expect(ref.variantId).toBeUndefined();
        expect(ref.canonical).toBe("openai/gpt-5.6");
      }
    });

    it("parses direct provider/model reference with variant", () => {
      const ref = parseInvocation("openai/gpt-5.6#high");
      expect(ref.kind).toBe("direct-model");
      if (ref.kind === "direct-model") {
        expect(ref.providerId).toBe("openai");
        expect(ref.modelId).toBe("gpt-5.6");
        expect(ref.variantId).toBe("high");
        expect(ref.canonical).toBe("openai/gpt-5.6#high");
      }
    });

    it("handles multiple forward slashes inside the model ID", () => {
      const ref = parseInvocation("openrouter/anthropic/claude-sonnet-4.5#high");
      expect(ref.kind).toBe("direct-model");
      if (ref.kind === "direct-model") {
        expect(ref.providerId).toBe("openrouter");
        expect(ref.modelId).toBe("anthropic/claude-sonnet-4.5");
        expect(ref.variantId).toBe("high");
        expect(ref.canonical).toBe("openrouter/anthropic/claude-sonnet-4.5#high");
      }
    });

    it("handles deeply nested slashes inside the model ID", () => {
      const ref = parseInvocation("local/org/dept/model-version-1");
      expect(ref.kind).toBe("direct-model");
      if (ref.kind === "direct-model") {
        expect(ref.providerId).toBe("local");
        expect(ref.modelId).toBe("org/dept/model-version-1");
      }
    });
  });

  describe("parseInvocation - Malformed references and error behavior", () => {
    it("throws on empty or whitespace invocation", () => {
      expect(() => parseInvocation("")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("   ")).toThrow(MalformedInvocationError);
    });

    it("throws on internal whitespace", () => {
      expect(() => parseInvocation("agent: sentinel")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("openai/ gpt-5")).toThrow(MalformedInvocationError);
    });

    it("throws on multiple '#' delimiters", () => {
      expect(() => parseInvocation("agent:sentinel#high#fast")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("openai/gpt-5#high#fast")).toThrow(MalformedInvocationError);
    });

    it("throws on empty variant after '#'", () => {
      expect(() => parseInvocation("agent:sentinel#")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("openai/gpt-5#")).toThrow(MalformedInvocationError);
    });

    it("throws on missing agent ID in canonical or shorthand agent reference", () => {
      expect(() => parseInvocation("agent:")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("agent:#high")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("a:")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("a:#high")).toThrow(MalformedInvocationError);
    });

    it("throws on missing provider or model in direct reference", () => {
      expect(() => parseInvocation("/gpt-5")).toThrow(MalformedInvocationError);
      expect(() => parseInvocation("openai/")).toThrow(MalformedInvocationError);
    });

    it("throws on non-agent and non-direct model string", () => {
      expect(() => parseInvocation("just-a-plain-string")).toThrow(MalformedInvocationError);
    });
  });
});
