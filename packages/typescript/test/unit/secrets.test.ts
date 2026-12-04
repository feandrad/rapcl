import {describe, expect, it} from "vitest";
import {interpolateEnvDeep, interpolateEnvString, isSensitiveKey, redactSecrets,} from "../../src/index.js";

describe("Secret Safety & Environment Interpolation", () => {
  describe("Environment Interpolation", () => {
    it("interpolates ${VAR} accurately", () => {
      const env = { TEST_API_KEY: "secret-12345", BASE_URL: "https://example.com" };
      const str = "Bearer ${TEST_API_KEY} at ${BASE_URL}";
      expect(interpolateEnvString(str, env)).toBe("Bearer secret-12345 at https://example.com");
    });

    it("preserves ${VAR} if variable is not in env", () => {
      const env = {};
      const str = "Bearer ${MISSING_VAR}";
      expect(interpolateEnvString(str, env)).toBe("Bearer ${MISSING_VAR}");
    });

    it("deeply interpolates nested objects and arrays", () => {
      const env = { KEY: "my-key", HOST: "localhost" };
      const input = {
        auth: { apiKey: "${KEY}" },
        endpoints: ["http://${HOST}:8080/v1"],
        count: 10,
      };

      const result = interpolateEnvDeep(input, env);
      expect(result).toEqual({
        auth: { apiKey: "my-key" },
        endpoints: ["http://localhost:8080/v1"],
        count: 10,
      });
    });
  });

  describe("Secret Redaction for Logs & Diagnostics", () => {
    it("identifies sensitive key patterns", () => {
      expect(isSensitiveKey("apiKey")).toBe(true);
      expect(isSensitiveKey("api_key")).toBe(true);
      expect(isSensitiveKey("secretToken")).toBe(true);
      expect(isSensitiveKey("password")).toBe(true);
      expect(isSensitiveKey("authorization")).toBe(true);
      expect(isSensitiveKey("timeout")).toBe(false);
      expect(isSensitiveKey("model")).toBe(false);
    });

    it("redacts sensitive fields in objects and nested structures", () => {
      const config = {
        model: "gpt-5.6",
        apiKey: "test-secret-key-never-logged",
        timeout: 300,
        nested: {
          password: "my-database-password",
          safeKey: "safe-value",
        },
        tokens: ["token-1", "token-2"],
      };

      const redacted = redactSecrets(config);

      expect(redacted.model).toBe("gpt-5.6");
      expect(redacted.apiKey).toBe("[REDACTED]");
      expect(redacted.timeout).toBe(300);
      expect(redacted.nested.password).toBe("[REDACTED]");
      expect(redacted.nested.safeKey).toBe("safe-value");
    });
  });
});
