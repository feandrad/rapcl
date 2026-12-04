/**
 * Secret safety and environment interpolation helpers.
 */

const ENV_VAR_REGEX = /\$\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;

/**
 * Interpolates environment variable references of the form `${VAR_NAME}`.
 * Only resolves variables present in the provided env mapping.
 */
export function interpolateEnvString(
  input: string,
  env: Record<string, string | undefined>
): string {
  return input.replace(ENV_VAR_REGEX, (match, varName: string) => {
    const value = env[varName];
    return value !== undefined ? value : match;
  });
}

/**
 * Recursively interpolates environment variables in string values of an object.
 */
export function interpolateEnvDeep<T>(
  data: T,
  env: Record<string, string | undefined>
): T {
  if (typeof data === "string") {
    return interpolateEnvString(data, env) as unknown as T;
  }
  if (Array.isArray(data)) {
    return data.map((item) => interpolateEnvDeep(item, env)) as unknown as T;
  }
  if (data !== null && typeof data === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data)) {
      result[key] = interpolateEnvDeep(value, env);
    }
    return result as unknown as T;
  }
  return data;
}

const SENSITIVE_KEY_PATTERNS = [
  /api[-_]?key/i,
  /secret/i,
  /password/i,
  /auth(orization)?/i,
  /token/i,
];

/**
 * Checks if a key name suggests sensitive content.
 */
export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
}

/**
 * Redacts sensitive fields from a data structure for safe diagnostic and log output.
 */
export function redactSecrets<T>(data: T): T {
  if (data === null || typeof data !== "object") {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => redactSecrets(item)) as unknown as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (isSensitiveKey(key) && typeof value === "string") {
      result[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      result[key] = redactSecrets(value);
    } else {
      result[key] = value;
    }
  }
  return result as unknown as T;
}
