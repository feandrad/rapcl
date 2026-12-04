/**
 * Pure, deterministic configuration merge implementation.
 *
 * Rules:
 * 1. Scalar values: more specific value replaces previous value.
 * 2. Plain objects: recursively merged.
 * 3. Arrays: completely replaced as a whole (never concatenated).
 * 4. Absent properties: previous values are preserved.
 * 5. Null values: replace previous value (no magical delete semantics).
 * 6. Immutability: neither input is mutated.
 */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

function deepClone<T>(value: T): T {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => deepClone(item)) as unknown as T;
  }
  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      result[key] = deepClone(value[key]);
    }
    return result as unknown as T;
  }
  return value;
}

/**
 * Purely merges source into target without mutating either argument.
 */
export function deepMerge<T extends Record<string, unknown>>(
  target: T,
  source?: Record<string, unknown> | null
): T {
  const result = deepClone(target) as Record<string, unknown>;

  if (!source || !isPlainObject(source)) {
    return result as T;
  }

  for (const [key, sourceVal] of Object.entries(source)) {
    if (sourceVal === undefined) {
      // Absent property in source preserves target
      continue;
    }

    const targetVal = result[key];

    if (Array.isArray(sourceVal)) {
      // Arrays are completely replaced
      result[key] = deepClone(sourceVal);
    } else if (isPlainObject(sourceVal)) {
      if (isPlainObject(targetVal)) {
        // Plain objects are recursively merged
        result[key] = deepMerge(targetVal, sourceVal);
      } else {
        result[key] = deepClone(sourceVal);
      }
    } else {
      // Scalar or null replaces target value
      result[key] = sourceVal;
    }
  }

  return result as T;
}
