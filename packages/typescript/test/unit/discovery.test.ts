import { describe, expect, it } from "vitest";
import {
  getAgent,
  getCapability,
  getHarness,
  listAgents,
  listCapabilities,
  listHarnesses,
  loadConfig,
  RAPclConfig,
  UnknownAgentError,
  UnknownCapabilityError,
} from "../../src/index.js";

describe("Agent Discovery & Capability Materialization", () => {
  const config: RAPclConfig = loadConfig({
    providers: {
      "cloud-llm": {
        type: "openai",
        model: "gpt-5.6",
        apiKey: "SUPER_SECRET_API_KEY",
        baseUrl: "https://internal-api.example.com",
        headers: { Authorization: "Bearer xyz" },
        internalOption: "private",
      },
    },
    capabilities: {
      "code-review": {
        name: "Code Review",
        description: "Analyze source code for defects and improvements.",
      },
      "repo-edit": {
        name: "Repository Editing",
        description: "Modify files within a git repository.",
      },
    },
    agents: {
      "review-bot": {
        provider: "cloud-llm",
        name: "Review Bot",
        description: "Automated code reviewer.",
        capabilities: ["code-review"],
      },
      "engineer-bot": {
        provider: "cloud-llm",
        name: "Engineer Bot",
        description: "Full-stack engineering agent.",
        capabilities: ["code-review", "repo-edit"],
      },
    },
    validate: false,
  });

  describe("Capabilities Discovery", () => {
    it("lists all capabilities as descriptors", () => {
      const caps = listCapabilities(config);
      expect(caps).toHaveLength(2);
      expect(caps.map((c) => c.id)).toContain("code-review");
      expect(caps.map((c) => c.id)).toContain("repo-edit");
    });

    it("gets capability descriptor by ID", () => {
      const cap = getCapability(config, "code-review");
      expect(cap).toEqual({
        id: "code-review",
        name: "Code Review",
        description: "Analyze source code for defects and improvements.",
      });
    });

    it("throws UnknownCapabilityError on non-existent capability", () => {
      expect(() => getCapability(config, "unknown-cap")).toThrow(UnknownCapabilityError);
    });
  });

  describe("Agent Discovery & Capability Materialization", () => {
    it("lists all agents with materialized capabilities", () => {
      const agents = listAgents(config);
      expect(agents).toHaveLength(2);

      const reviewBot = agents.find((a) => a.id === "review-bot");
      expect(reviewBot).toBeDefined();
      expect(reviewBot?.name).toBe("Review Bot");
      expect(reviewBot?.capabilities).toEqual([
        {
          id: "code-review",
          name: "Code Review",
          description: "Analyze source code for defects and improvements.",
        },
      ]);

      const engineerBot = agents.find((a) => a.id === "engineer-bot");
      expect(engineerBot).toBeDefined();
      expect(engineerBot?.capabilities).toHaveLength(2);
    });

    it("gets agent descriptor by ID with materialized capabilities", () => {
      const agent = getAgent(config, "engineer-bot");
      expect(agent.id).toBe("engineer-bot");
      expect(agent.name).toBe("Engineer Bot");
      expect(agent.capabilities).toEqual([
        {
          id: "code-review",
          name: "Code Review",
          description: "Analyze source code for defects and improvements.",
        },
        {
          id: "repo-edit",
          name: "Repository Editing",
          description: "Modify files within a git repository.",
        },
      ]);
    });

    it("throws UnknownAgentError on non-existent agent", () => {
      expect(() => getAgent(config, "unknown-agent")).toThrow(UnknownAgentError);
    });

    it("throws UnknownCapabilityError if agent references undefined capability", () => {
      const brokenConfig = loadConfig({
        providers: { test: { type: "test", model: "test" } },
        agents: {
          bad: {
            provider: "test",
            name: "Bad",
            description: "Bad",
            capabilities: ["missing-cap"],
          },
        },
        capabilities: {},
        validate: false,
      });

      expect(() => getAgent(brokenConfig, "bad")).toThrow(UnknownCapabilityError);
    });

    it("STRICT SECRET SAFETY: never exposes provider secrets or backend urls in AgentDescriptor", () => {
      const agent = getAgent(config, "review-bot");
      const serialized = JSON.stringify(agent);

      expect(serialized).not.toContain("SUPER_SECRET_API_KEY");
      expect(serialized).not.toContain("https://internal-api.example.com");
      expect(serialized).not.toContain("internalOption");
      expect(serialized).not.toContain("Authorization");

      // Verify shape only contains safe public fields
      expect(Object.keys(agent)).toEqual(["id", "name", "description", "capabilities"]);
    });
  });

  describe("Harnesses Discovery", () => {
    const configWithHarnesses: RAPclConfig = loadConfig({
      providers: {
        "cloud-llm": {
          type: "openai",
          model: "gpt-5.6",
        },
      },
      capabilities: {},
      agents: {},
      harnesses: {
        agy: {
          command: "agy",
          name: "Antigravity CLI",
          description: "Google DeepMind Antigravity CLI agent harness",
          available: true,
          path: "/usr/local/bin/agy",
          platforms: {
            darwin: {
              command: "caffeinate",
              args: ["-i", "agy", "--auto", "--max-turns", "50", "--prompt-file", "$PROMPT_FILE"],
            },
            linux: {
              command: "agy",
              args: ["--auto", "--max-turns", "50", "--prompt-file", "$PROMPT_FILE"],
            },
          },
        },
      },
      validate: true,
    });

    it("lists all registered harnesses", () => {
      const harnesses = listHarnesses(configWithHarnesses);
      expect(harnesses).toHaveLength(1);
      expect(harnesses[0].id).toBe("agy");
      expect(harnesses[0].command).toBe("agy");
      expect(harnesses[0].available).toBe(true);
      expect(harnesses[0].platforms?.darwin?.command).toBe("caffeinate");
    });

    it("gets harness by ID", () => {
      const harness = getHarness(configWithHarnesses, "agy");
      expect(harness).toBeDefined();
      expect(harness?.name).toBe("Antigravity CLI");
      expect(harness?.platforms?.linux?.command).toBe("agy");
    });

    it("returns undefined for unknown harness", () => {
      expect(getHarness(configWithHarnesses, "unknown")).toBeUndefined();
    });

    it("returns empty list if config has no harnesses", () => {
      expect(listHarnesses(config)).toEqual([]);
    });
  });
});

