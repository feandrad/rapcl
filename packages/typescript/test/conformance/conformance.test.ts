import * as fs from "node:fs";
import * as path from "node:path";
import {describe, expect, it} from "vitest";
import {
    applyLocalModelOverrides,
    assertValidConfig,
    getAgent,
    getAgentAccess,
    listAgents,
    loadConfig,
    parseInvocation,
    RAPclError,
    resolveInvocation,
    validateConfig,
} from "../../src/index.js";

const conformanceDir = path.resolve(import.meta.dirname, "../../../../conformance");
const validDir = path.join(conformanceDir, "valid");
const invalidDir = path.join(conformanceDir, "invalid");
const expectedDir = path.join(conformanceDir, "expected");

describe("Conformance Test Suite - Valid Fixtures", () => {
  const validFiles = fs.readdirSync(validDir).filter((f) => f.endsWith(".json"));

  for (const file of validFiles) {
    const testName = path.basename(file, ".json");
    const fixturePath = path.join(validDir, file);
    const expectedPath = path.join(expectedDir, file);

    it(`should pass valid conformance test: ${testName}`, () => {
      const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));
      const expected = JSON.parse(fs.readFileSync(expectedPath, "utf-8"));

      let actual: unknown;

      switch (fixture.action) {
        case "resolveInvocation": {
          const config = loadConfig({
            providers: fixture.config.providers,
            agents: fixture.config.agents,
            capabilities: fixture.config.capabilities,
            localModels: fixture.config.localModels,
            validate: false,
          });
          const resolved = resolveInvocation(
            config,
            fixture.invocation,
            fixture.runtimeOverrides
          );
          actual = resolved;
          break;
        }

        case "getAgent": {
          const config = loadConfig({
            providers: fixture.config.providers,
            agents: fixture.config.agents,
            capabilities: fixture.config.capabilities,
            localModels: fixture.config.localModels,
            validate: false,
          });
          actual = getAgent(config, fixture.agentId);
          break;
        }

        case "listAgents": {
          const config = loadConfig({
            providers: fixture.config.providers,
            agents: fixture.config.agents,
            capabilities: fixture.config.capabilities,
            localModels: fixture.config.localModels,
            validate: false,
          });
          actual = listAgents(config);
          break;
        }

        case "applyLocalModelOverrides": {
          actual = applyLocalModelOverrides(fixture.upstream, fixture.local);
          break;
        }

        case "getAgentAccess": {
          const config = loadConfig({
            providers: fixture.config.providers,
            agents: fixture.config.agents,
            capabilities: fixture.config.capabilities,
            localModels: fixture.config.localModels,
            validate: false,
          });
          actual = getAgentAccess(config, fixture.agentId, fixture.variantId);
          break;
        }

        case "parseInvocation": {
          actual = parseInvocation(fixture.invocation);
          break;
        }

        default:
          throw new Error(`Unknown action "${fixture.action}" in ${file}`);
      }

      // Assert match against expected (ignoring incidental fields if expected is a subset)
      if (Array.isArray(expected)) {
        expect(actual).toEqual(expected);
      } else {
        expect(actual).toMatchObject(expected);
      }
    });
  }
});

describe("Conformance Test Suite - Invalid Fixtures", () => {
  const invalidFiles = fs.readdirSync(invalidDir).filter((f) => f.endsWith(".json"));

  for (const file of invalidFiles) {
    const testName = path.basename(file, ".json");
    const fixturePath = path.join(invalidDir, file);
    const expectedPath = path.join(expectedDir, file);

    it(`should fail invalid conformance test with expected error: ${testName}`, () => {
      const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf-8"));
      const expected = JSON.parse(fs.readFileSync(expectedPath, "utf-8"));

      let caughtError: unknown;

      try {
        switch (fixture.action) {
          case "resolveInvocation": {
            const config = loadConfig({
              providers: fixture.config.providers,
              agents: fixture.config.agents,
              capabilities: fixture.config.capabilities,
              localModels: fixture.config.localModels,
              validate: false,
            });
            resolveInvocation(
              config,
              fixture.invocation,
              fixture.runtimeOverrides
            );
            break;
          }

          case "getAgent": {
            const config = loadConfig({
              providers: fixture.config.providers,
              agents: fixture.config.agents,
              capabilities: fixture.config.capabilities,
              localModels: fixture.config.localModels,
              validate: false,
            });
            getAgent(config, fixture.agentId);
            break;
          }

          case "validateConfig": {
            const config = loadConfig({
              providers: fixture.config.providers,
              agents: fixture.config.agents,
              capabilities: fixture.config.capabilities,
              localModels: fixture.config.localModels,
              validate: false,
            });
            assertValidConfig(config);
            break;
          }

          case "getAgentAccess": {
            const config = loadConfig({
              providers: fixture.config.providers,
              agents: fixture.config.agents,
              capabilities: fixture.config.capabilities,
              localModels: fixture.config.localModels,
              validate: false,
            });
            getAgentAccess(config, fixture.agentId, fixture.variantId);
            break;
          }

          case "parseInvocation": {
            parseInvocation(fixture.invocation);
            break;
          }

          default:
            throw new Error(`Unknown action "${fixture.action}" in ${file}`);
        }
      } catch (err: unknown) {
        caughtError = err;
      }

      expect(caughtError).toBeDefined();
      if (caughtError instanceof RAPclError) {
        expect(caughtError.code).toBe(expected.error);
      } else {
        throw caughtError;
      }
    });
  }
});
