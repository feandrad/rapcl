import {describe, expect, it} from "vitest";
import {deepMerge} from "../../src/index.js";

describe("Deterministic Merge Semantics", () => {
  it("replaces scalar values with more specific value", () => {
    const target = { timeout: 300, effort: "low", flag: false };
    const source = { timeout: 120, effort: "high", flag: true };

    const result = deepMerge(target, source);
    expect(result).toEqual({ timeout: 120, effort: "high", flag: true });
  });

  it("recursively merges plain objects", () => {
    const target = {
      nested: {
        keep: "target-val",
        override: "old-val",
        deep: { a: 1, b: 2 },
      },
    };
    const source = {
      nested: {
        override: "new-val",
        extra: "source-val",
        deep: { b: 99, c: 3 },
      },
    };

    const result = deepMerge(target, source);
    expect(result).toEqual({
      nested: {
        keep: "target-val",
        override: "new-val",
        extra: "source-val",
        deep: { a: 1, b: 99, c: 3 },
      },
    });
  });

  it("completely replaces arrays instead of concatenating", () => {
    const target = { tags: ["a", "b", "c"], list: [1, 2] };
    const source = { tags: ["z"], list: [3, 4, 5] };

    const result = deepMerge(target, source);
    expect(result.tags).toEqual(["z"]);
    expect(result.list).toEqual([3, 4, 5]);
  });

  it("preserves absent properties in source", () => {
    const target = { a: 1, b: 2, c: { x: 10 } };
    const source = { b: 20 };

    const result = deepMerge(target, source);
    expect(result.a).toBe(1);
    expect(result.b).toBe(20);
    expect(result.c).toEqual({ x: 10 });
  });

  it("handles null values without delete semantics", () => {
    const target = { keep: "val", nullable: "initial" };
    const source = { nullable: null };

    const result = deepMerge(target, source);
    expect(result.keep).toBe("val");
    expect(result.nullable).toBeNull();
  });

  it("strictly guarantees immutability for both target and source", () => {
    const target = {
      timeout: 300,
      tags: ["tag1"],
      nested: { val: "original" },
    };
    const source = {
      timeout: 600,
      tags: ["tag2"],
      nested: { val: "updated" },
    };

    const targetBefore = JSON.parse(JSON.stringify(target));
    const sourceBefore = JSON.parse(JSON.stringify(source));

    const result = deepMerge(target, source);

    // Target must not be modified
    expect(target).toEqual(targetBefore);
    // Source must not be modified
    expect(source).toEqual(sourceBefore);

    // Result must have distinct references
    expect(result).not.toBe(target);
    expect(result.nested).not.toBe(target.nested);
    expect(result.nested).not.toBe(source.nested);
    expect(result.tags).not.toBe(source.tags);
  });
});
