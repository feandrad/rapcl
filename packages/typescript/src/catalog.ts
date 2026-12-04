import {
    CatalogCacheEntry,
    CatalogCacheStorage,
    CatalogConfig,
    EffectiveModelCatalog,
    HttpGetClient,
    LocalModelMetadata,
    ModelCatalogEntry,
} from "./types.js";
import {CatalogError} from "./errors.js";

/**
 * Parses a human duration string (e.g. "24h", "7d", "30m", "60s") into milliseconds.
 * If a number is passed, it is treated as milliseconds.
 */
export function parseDurationToMs(duration: string | number | undefined, defaultMs: number): number {
  if (duration === undefined) {
    return defaultMs;
  }
  if (typeof duration === "number") {
    return duration;
  }

  const match = duration.trim().match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
  if (!match) {
    throw new CatalogError(`Invalid duration format "${duration}". Expected format like "24h", "7d", "30m", or "60s".`);
  }

  const value = parseFloat(match[1] as string);
  const unit = (match[2] as string).toLowerCase();

  switch (unit) {
    case "s":
    case "sec":
    case "seconds":
      return value * 1000;
    case "m":
    case "min":
    case "minutes":
      return value * 60 * 1000;
    case "h":
    case "hr":
    case "hours":
      return value * 60 * 60 * 1000;
    case "d":
    case "day":
    case "days":
      return value * 24 * 60 * 60 * 1000;
    default:
      throw new CatalogError(`Unsupported duration unit "${unit}" in duration "${duration}".`);
  }
}

/**
 * Normalizes raw upstream models.dev payload into a Record<string, ModelCatalogEntry>.
 */
function normalizeUpstreamCatalog(raw: unknown): Record<string, ModelCatalogEntry> {
  const result: Record<string, ModelCatalogEntry> = {};

  if (!raw || typeof raw !== "object") {
    return result;
  }

  // models.dev endpoints:
  // /models.json returns { "openai/gpt-5": { ... } } or /api.json returns { "openai": { "models": { ... } } }
  const data = raw as Record<string, unknown>;

  // Check if it's provider-nested (api.json format)
  const isProviderNested = Object.values(data).some(
    (v) => v && typeof v === "object" && "models" in (v as Record<string, unknown>)
  );

  if (isProviderNested) {
    for (const [providerId, providerObj] of Object.entries(data)) {
      if (providerObj && typeof providerObj === "object" && "models" in (providerObj as Record<string, unknown>)) {
        const models = (providerObj as Record<string, unknown>).models as Record<string, unknown>;
        if (models && typeof models === "object") {
          for (const [modelId, meta] of Object.entries(models)) {
            const compositeKey = `${providerId}/${modelId}`;
            result[compositeKey] = {
              id: compositeKey,
              ...(meta && typeof meta === "object" ? meta : {}),
            };
          }
        }
      }
    }
    return result;
  }

  // Otherwise treat as flat model map
  for (const [key, val] of Object.entries(data)) {
    if (val && typeof val === "object") {
      result[key] = {
        id: key,
        ...(val as Record<string, unknown>),
      };
    }
  }

  return result;
}

export interface LoadModelCatalogOptions {
  readonly config: CatalogConfig;
  readonly httpClient?: HttpGetClient;
  readonly cache?: CatalogCacheStorage;
  readonly now?: () => number;
}

/**
 * In-memory fallback cache storage.
 */
class InMemoryCacheStorage implements CatalogCacheStorage {
  private store = new Map<string, CatalogCacheEntry>();

  get(key: string): CatalogCacheEntry | null {
    return this.store.get(key) ?? null;
  }

  set(key: string, entry: CatalogCacheEntry): void {
    this.store.set(key, entry);
  }
}

const defaultInMemoryCache = new InMemoryCacheStorage();

/**
 * Loads the model catalog from models.dev using either rolling or pinned mode.
 * Supports caching, refresh intervals, and fallback up to maxStaleAge.
 */
export async function loadModelCatalog(
  options: LoadModelCatalogOptions
): Promise<Record<string, ModelCatalogEntry>> {
  const { config, httpClient, now = () => Date.now() } = options;
  const cache = options.cache ?? defaultInMemoryCache;

  if (config.mode === "pinned") {
    const cacheKey = `models.dev:pinned:${config.revision}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      return cached.catalog;
    }

    if (!httpClient) {
      throw new CatalogError(
        `HTTP client required to fetch pinned catalog revision "${config.revision}".`
      );
    }

    const url = `https://models.dev/catalog.json?ref=${encodeURIComponent(config.revision)}`;
    try {
      const response = await httpClient(url, {
        "X-Catalog-Revision": config.revision,
      });

      if (response.status < 200 || response.status >= 300) {
        throw new CatalogError(
          `Failed to fetch pinned catalog revision "${config.revision}". Upstream responded with status ${response.status}.`
        );
      }

      const catalog = normalizeUpstreamCatalog(response.data);
      await cache.set(cacheKey, {
        timestamp: now(),
        catalog,
        revision: config.revision,
      });

      return catalog;
    } catch (err: unknown) {
      if (err instanceof CatalogError) throw err;
      throw new CatalogError(
        `Network error fetching pinned catalog revision "${config.revision}": ${err instanceof Error ? err.message : String(err)}`,
        err
      );
    }
  }

  // Rolling mode
  const cacheKey = "models.dev:rolling";
  const refreshIntervalMs = parseDurationToMs(config.refreshInterval, 24 * 60 * 60 * 1000); // 24 hours
  const maxStaleAgeMs = parseDurationToMs(config.maxStaleAge, 7 * 24 * 60 * 60 * 1000);       // 7 days

  const cached = await cache.get(cacheKey);
  const currentTime = now();

  // Cache exists and is fresh within refreshInterval
  if (cached && !config.refreshOnStartup && currentTime - cached.timestamp < refreshIntervalMs) {
    return cached.catalog;
  }

  // Need refresh or first fetch
  if (!httpClient) {
    if (cached) {
      // If no HTTP client is available but cache is present
      const age = currentTime - cached.timestamp;
      if (age <= maxStaleAgeMs) {
        return cached.catalog;
      }
      throw new CatalogError(
        `Cached catalog is older than maxStaleAge (${age}ms > ${maxStaleAgeMs}ms) and no HTTP client was provided to refresh.`
      );
    }
    throw new CatalogError("No cached catalog available and no HTTP client provided.");
  }

  // Attempt upstream fetch
  const url = "https://models.dev/catalog.json";
  try {
    const response = await httpClient(url);
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Upstream returned HTTP ${response.status}`);
    }

    const freshCatalog = normalizeUpstreamCatalog(response.data);
    await cache.set(cacheKey, {
      timestamp: currentTime,
      catalog: freshCatalog,
    });
    return freshCatalog;
  } catch (upstreamErr) {
    // Upstream fetch failed; evaluate staleness policy
    if (cached) {
      const age = currentTime - cached.timestamp;
      if (age <= maxStaleAgeMs) {
        // Cache is stale but within permissible maxStaleAge
        return cached.catalog;
      }
      throw new CatalogError(
        `Upstream refresh failed and cached catalog exceeds maxStaleAge (${age}ms > ${maxStaleAgeMs}ms).`,
        upstreamErr
      );
    }
    throw new CatalogError(
      `Failed to fetch upstream catalog and no cache exists: ${upstreamErr instanceof Error ? upstreamErr.message : String(upstreamErr)}`,
      upstreamErr
    );
  }
}

/**
 * Applies user-defined local model metadata over upstream catalog metadata.
 *
 * Precedence:
 * local user model metadata > upstream model metadata
 *
 * Invariants:
 * - If the same model identifier exists in both sources, local wins.
 * - This is NOT a validation error.
 * - Emits a clear warning communicating that upstream metadata is shadowed.
 * - Never modifies inputs.
 */
export function applyLocalModelOverrides(
  upstreamCatalog: Record<string, ModelCatalogEntry>,
  localModels: Record<string, LocalModelMetadata>,
  onWarning?: (message: string) => void
): EffectiveModelCatalog {
  const result: Record<string, ModelCatalogEntry> = {};

  // Copy upstream entries
  for (const [key, upstreamEntry] of Object.entries(upstreamCatalog)) {
    result[key] = { ...upstreamEntry };
  }

  // Apply local entries with precedence
  for (const [modelKey, localEntry] of Object.entries(localModels)) {
    const existingUpstream = result[modelKey];

    if (existingUpstream) {
      const warningMessage = `WARNING: User-defined model "${modelKey}" overrides metadata from models.dev. Upstream metadata will be shadowed for this model.`;
      if (onWarning) {
        onWarning(warningMessage);
      }
      result[modelKey] = {
        ...existingUpstream,
        ...localEntry,
        id: modelKey,
      };
    } else {
      result[modelKey] = {
        id: modelKey,
        ...localEntry,
      };
    }
  }

  return Object.freeze(result);
}
