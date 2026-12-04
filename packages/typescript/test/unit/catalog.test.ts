import {describe, expect, it, vi} from "vitest";
import {
    applyLocalModelOverrides,
    CatalogCacheEntry,
    CatalogCacheStorage,
    CatalogError,
    loadModelCatalog,
    parseDurationToMs,
} from "../../src/index.js";

class MockCache implements CatalogCacheStorage {
  public store = new Map<string, CatalogCacheEntry>();

  get(key: string) {
    return this.store.get(key) ?? null;
  }

  set(key: string, entry: CatalogCacheEntry) {
    this.store.set(key, entry);
  }
}

describe("Model Catalog & Local Metadata Overrides", () => {
  describe("parseDurationToMs", () => {
    it("parses valid duration units", () => {
      expect(parseDurationToMs("60s", 0)).toBe(60 * 1000);
      expect(parseDurationToMs("30m", 0)).toBe(30 * 60 * 1000);
      expect(parseDurationToMs("24h", 0)).toBe(24 * 60 * 60 * 1000);
      expect(parseDurationToMs("7d", 0)).toBe(7 * 24 * 60 * 60 * 1000);
    });

    it("returns default when duration is undefined", () => {
      expect(parseDurationToMs(undefined, 5000)).toBe(5000);
    });

    it("throws on invalid format or unit", () => {
      expect(() => parseDurationToMs("invalid", 0)).toThrow(CatalogError);
      expect(() => parseDurationToMs("10years", 0)).toThrow(CatalogError);
    });
  });

  describe("applyLocalModelOverrides", () => {
    it("applies local metadata over upstream with local precedence", () => {
      const upstream = {
        "openai/gpt-5": {
          id: "openai/gpt-5",
          name: "GPT-5 Upstream",
          reasoning: false,
          contextWindow: 128000,
        },
      };

      const local = {
        "openai/gpt-5": {
          name: "GPT-5 Local Override",
          reasoning: true,
        },
        "custom/model": {
          name: "Custom Local Model",
          reasoning: true,
        },
      };

      const warnings: string[] = [];
      const onWarning = (msg: string) => warnings.push(msg);

      const effective = applyLocalModelOverrides(upstream, local, onWarning);

      // Verify override
      expect(effective["openai/gpt-5"]).toEqual({
        id: "openai/gpt-5",
        name: "GPT-5 Local Override",
        reasoning: true,
        contextWindow: 128000, // Preserved from upstream
      });

      // Verify added local model
      expect(effective["custom/model"]).toEqual({
        id: "custom/model",
        name: "Custom Local Model",
        reasoning: true,
      });

      // Verify warning emitted for shadowing upstream
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('User-defined model "openai/gpt-5" overrides metadata');

      // Verify immutability
      expect(upstream["openai/gpt-5"]?.name).toBe("GPT-5 Upstream");
    });
  });

  describe("loadModelCatalog - Rolling & Pinned Modes", () => {
    it("fetches and caches rolling catalog on initial load", async () => {
      const cache = new MockCache();
      const mockHttpClient = vi.fn().mockResolvedValue({
        status: 200,
        data: {
          "openai/gpt-5": { name: "GPT 5", reasoning: true },
        },
      });

      let currentTime = 1000000;
      const catalog = await loadModelCatalog({
        config: {
          source: "models.dev",
          mode: "rolling",
          refreshInterval: "1h",
          maxStaleAge: "7d",
        },
        httpClient: mockHttpClient,
        cache,
        now: () => currentTime,
      });

      expect(mockHttpClient).toHaveBeenCalledTimes(1);
      expect(catalog["openai/gpt-5"]?.name).toBe("GPT 5");

      // Verify stored in cache
      expect(cache.store.has("models.dev:rolling")).toBe(true);

      // Second call within refreshInterval uses cache without calling httpClient again
      currentTime += 30 * 60 * 1000; // +30 minutes
      const cachedCatalog = await loadModelCatalog({
        config: {
          source: "models.dev",
          mode: "rolling",
          refreshInterval: "1h",
          maxStaleAge: "7d",
        },
        httpClient: mockHttpClient,
        cache,
        now: () => currentTime,
      });

      expect(mockHttpClient).toHaveBeenCalledTimes(1);
      expect(cachedCatalog["openai/gpt-5"]?.name).toBe("GPT 5");
    });

    it("falls back to stale cache within maxStaleAge if upstream refresh fails", async () => {
      const cache = new MockCache();
      const initialTime = 1000000;

      // Seed cache
      cache.set("models.dev:rolling", {
        timestamp: initialTime,
        catalog: {
          "openai/gpt-5": { id: "openai/gpt-5", name: "Cached GPT 5" },
        },
      });

      // Upstream fetch will fail
      const failingHttpClient = vi.fn().mockRejectedValue(new Error("Network connection error"));

      // Advance time beyond refreshInterval (1h) but within maxStaleAge (7d)
      const advanceTime = initialTime + 2 * 60 * 60 * 1000; // +2 hours

      const catalog = await loadModelCatalog({
        config: {
          source: "models.dev",
          mode: "rolling",
          refreshInterval: "1h",
          maxStaleAge: "7d",
        },
        httpClient: failingHttpClient,
        cache,
        now: () => advanceTime,
      });

      expect(failingHttpClient).toHaveBeenCalledTimes(1);
      expect(catalog["openai/gpt-5"]?.name).toBe("Cached GPT 5");
    });

    it("rejects and throws CatalogError when stale cache exceeds maxStaleAge and refresh fails", async () => {
      const cache = new MockCache();
      const initialTime = 1000000;

      cache.set("models.dev:rolling", {
        timestamp: initialTime,
        catalog: {
          "openai/gpt-5": { id: "openai/gpt-5", name: "Very Old GPT 5" },
        },
      });

      const failingHttpClient = vi.fn().mockRejectedValue(new Error("Network connection error"));

      // Advance time beyond maxStaleAge (7d + 1 hour)
      const pastMaxStale = initialTime + (7 * 24 + 1) * 60 * 60 * 1000;

      await expect(
        loadModelCatalog({
          config: {
            source: "models.dev",
            mode: "rolling",
            refreshInterval: "1h",
            maxStaleAge: "7d",
          },
          httpClient: failingHttpClient,
          cache,
          now: () => pastMaxStale,
        })
      ).rejects.toThrow(CatalogError);
    });

    it("fetches and caches pinned catalog by revision", async () => {
      const cache = new MockCache();
      const mockHttpClient = vi.fn().mockResolvedValue({
        status: 200,
        data: {
          "openai/gpt-pinned": { name: "Pinned GPT", reasoning: true },
        },
      });

      const catalog = await loadModelCatalog({
        config: {
          source: "models.dev",
          mode: "pinned",
          revision: "rev-2026-09",
        },
        httpClient: mockHttpClient,
        cache,
      });

      expect(mockHttpClient).toHaveBeenCalledWith(
        "https://models.dev/catalog.json?ref=rev-2026-09",
        expect.objectContaining({ "X-Catalog-Revision": "rev-2026-09" })
      );
      expect(catalog["openai/gpt-pinned"]?.name).toBe("Pinned GPT");

      // Verify cached under pinned key
      expect(cache.store.has("models.dev:pinned:rev-2026-09")).toBe(true);

      // Repeat call hits cache
      await loadModelCatalog({
        config: {
          source: "models.dev",
          mode: "pinned",
          revision: "rev-2026-09",
        },
        httpClient: mockHttpClient,
        cache,
      });

      expect(mockHttpClient).toHaveBeenCalledTimes(1);
    });
  });
});
