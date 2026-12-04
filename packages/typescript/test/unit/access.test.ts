import {describe, expect, it} from "vitest";
import {
    AgentAccessNotConfiguredError,
    getAgent,
    getAgentAccess,
    InvalidAccessConfigError,
    listAgents,
    loadConfig,
    RAPclConfig,
    resolveInvocation,
    UnknownAgentError,
    validateConfig,
} from "../../src/index.js";

describe("Agent Access Adapter Contract", () => {
  const config: RAPclConfig = loadConfig({
    providers: {
      "cloud-llm": {
        type: "anthropic",
        model: "claude-sonnet-4.5",
      },
      "local-llm": {
        type: "openai-compatible",
        baseUrl: "http://localhost:11434/v1",
        model: "qwen3-coder:30b",
      },
    },
    capabilities: {
      "code-review": {
        name: "Code Review",
        description: "Analyze code for issues.",
      },
    },
    agents: {
      "cli-agent": {
        provider: "local-llm",
        name: "CLI Agent",
        description: "Command-backed agent.",
        access: {
          type: "command",
          command: "orc",
          args: ["--mode", "batch"],
        },
      },
      "http-agent": {
        provider: "cloud-llm",
        name: "HTTP Agent",
        description: "Daemon-backed agent.",
        access: {
          type: "http",
          endpoint: "http://127.0.0.1:9000/agent",
        },
      },
      "socket-agent": {
        provider: "local-llm",
        name: "Socket Agent",
        description: "IPC-backed agent.",
        access: {
          type: "socket",
          path: "/tmp/agent.sock",
        },
      },
      "custom-agent": {
        provider: "cloud-llm",
        name: "Custom Agent",
        description: "Custom adapter agent.",
        access: {
          type: "custom",
          adapter: "grpc-harness",
          config: { tls: true, retries: 3 },
        },
      },
      "plain-agent": {
        provider: "cloud-llm",
        name: "Plain Agent",
        description: "Agent without access configuration.",
        capabilities: ["code-review"],
      },
    },
    validate: false,
  });

  describe("Access Type Resolution (getAgentAccess)", () => {
    it("resolves command access definition", () => {
      const access = getAgentAccess(config, "cli-agent");
      expect(access).toEqual({
        type: "command",
        command: "orc",
        args: ["--mode", "batch"],
      });
    });

    it("resolves http access definition", () => {
      const access = getAgentAccess(config, "http-agent");
      expect(access).toEqual({
        type: "http",
        endpoint: "http://127.0.0.1:9000/agent",
      });
    });

    it("resolves socket access definition", () => {
      const access = getAgentAccess(config, "socket-agent");
      expect(access).toEqual({
        type: "socket",
        path: "/tmp/agent.sock",
      });
    });

    it("resolves custom access definition", () => {
      const access = getAgentAccess(config, "custom-agent");
      expect(access).toEqual({
        type: "custom",
        adapter: "grpc-harness",
        config: { tls: true, retries: 3 },
      });
    });
  });

  describe("Discovery Isolation", () => {
    it("does not expose access configuration in listAgents()", () => {
      const agents = listAgents(config);
      for (const agent of agents) {
        expect(agent).not.toHaveProperty("access");
        expect(Object.keys(agent).sort()).toEqual(
          ["capabilities", "description", "id", "name"].sort()
        );
      }
    });

    it("does not expose access configuration in getAgent()", () => {
      const agent = getAgent(config, "cli-agent");
      expect(agent).not.toHaveProperty("access");
      expect(Object.keys(agent).sort()).toEqual(
        ["capabilities", "description", "id", "name"].sort()
      );
    });
  });

  describe("Provider and Access Adapter Orthogonality", () => {
    it("resolves provider independently from access adapter", () => {
      const resolved = resolveInvocation(config, "agent:cli-agent");
      expect(resolved.kind).toBe("agent");
      expect(resolved.provider.type).toBe("openai-compatible");
      expect(resolved.provider.model).toBe("qwen3-coder:30b");
      expect(resolved.agent.id).toBe("cli-agent");
      expect(resolved.agent).not.toHaveProperty("access");
    });
  });

  describe("Error Handling", () => {
    it("throws UnknownAgentError for non-existent agent", () => {
      expect(() => getAgentAccess(config, "non-existent")).toThrow(
        UnknownAgentError
      );
    });

    it("throws AgentAccessNotConfiguredError when access is not configured", () => {
      expect(() => getAgentAccess(config, "plain-agent")).toThrow(
        AgentAccessNotConfiguredError
      );
    });

    it("throws InvalidAccessConfigError when access is not an object", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: "not-an-object" as unknown,
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for unsupported transport type", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "quantum-telepathy" },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for empty command string", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "command", command: "" },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for invalid command args", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "command", command: "orc", args: [123] as unknown },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for empty http endpoint", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "http", endpoint: "   " },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for empty socket path", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "socket", path: "" },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError for empty custom adapter name", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: { type: "custom", adapter: "" },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });

    it("throws InvalidAccessConfigError when runtime lifecycle properties are defined", () => {
      const badConfig = {
        ...config,
        agents: {
          bad: {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: {
              type: "command",
              command: "orc",
              restart: "always",
            },
          },
        },
      } as unknown as RAPclConfig;

      expect(() => getAgentAccess(badConfig, "bad")).toThrow(
        InvalidAccessConfigError
      );
    });
  });

  describe("Configuration Validation (validateConfig)", () => {
    it("validates that valid access configs pass", () => {
      const result = validateConfig(config);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("records validation errors for invalid access definitions", () => {
      const invalidCfg = {
        ...config,
        agents: {
          "bad-lifecycle": {
            provider: "cloud-llm",
            name: "Bad",
            description: "Bad",
            access: {
              type: "command",
              command: "orc",
              pid: 1234,
            },
          },
          "bad-type": {
            provider: "cloud-llm",
            name: "Bad Type",
            description: "Bad Type",
            access: {
              type: "grpc",
            },
          },
        },
      } as unknown as RAPclConfig;

      const result = validateConfig(invalidCfg);
      expect(result.valid).toBe(false);
      expect(
        result.errors.some((e) => e.includes("runtime lifecycle property"))
      ).toBe(true);
      expect(
        result.errors.some((e) => e.includes("invalid or missing \"type\""))
      ).toBe(true);
    });
  });
});
