# Technical Specification: Model Metadata Catalog Service (`PRD-MODEL-CATALOG`)

## Why

Model capabilities (such as context window size, max output tokens, reasoning support, tool call abilities, and multimodal attachment support) change rapidly across AI vendors. Maintaining a static catalog inside an application or configuration framework causes metadata to become outdated quickly and couples catalog updates to software release cycles.

Conversely, developers often run custom fine-tunes, internal models, or need to correct upstream metadata discrepancies without modifying upstream databases.

RAPcl decouples the model catalog by consuming dynamic external metadata from [models.dev](https://models.dev/) while giving users full authoritative precedence over local model metadata via `models.local.json`.

### Goals

1. **Dynamic Upstream Integration**: Ingest rich model capability and specification metadata from the open models.dev catalog without vendoring a static database.
2. **Flexible Caching Strategies**: Support both dynamic updating (`rolling` mode) for developer machines and immutable snapshots (`pinned` mode) for CI and production.
3. **Local Overrides Precedence**: Empower users to define local or custom models and override upstream metadata deterministically.
4. **Diagnostic Awareness**: Alert users when a local model definition deliberately shadows upstream catalog entries.

## What

### Functional Requirements

#### External Catalog Consumption
- **REQ-CAT-1 (Upstream Ingestion)**: The system MUST support fetching external model specifications from models.dev programmatically.
- **REQ-CAT-2 (Rolling Mode)**:
  - The system MUST support a `rolling` catalog mode that caches fetched metadata locally.
  - The cache MUST be refreshed when expired according to `refreshInterval`.
  - If upstream refresh fails, the system MUST continue serving cached data up to `maxStaleAge`. Beyond `maxStaleAge`, execution MUST report a descriptive error.
- **REQ-CAT-3 (Pinned Mode)**:
  - The system MUST support a `pinned` catalog mode that locks metadata to a specific upstream revision or commit identifier.
  - In pinned mode, fetched metadata MUST be immutable and reproducible across test runs and CI pipelines.

#### Local Model Metadata (`models.local.json`)
- **REQ-LOC-1 (User Ownership)**: Local model metadata MUST reside in a dedicated user-owned configuration file (`models.local.json`) validated against `models-local.schema.json`.
- **REQ-LOC-2 (Custom Model Declaration)**: Users MUST be able to define custom, fine-tuned, or private models not present in upstream catalogs.
- **REQ-LOC-3 (Deterministic Precedence)**: Local model metadata MUST strictly take precedence over upstream catalog metadata for identical model identifiers:
  ```text
  Effective Model Metadata = Upstream Catalog Entry ⊕ Local Model Metadata
  ```
- **REQ-LOC-4 (Preservation of Local Files)**: Upstream cache updates or refreshes MUST NEVER modify or overwrite `models.local.json`.

#### Diagnostic Notifications
- **REQ-DIAG-1 (Shadow Warning)**: When a model definition in `models.local.json` overrides an existing upstream entry, the system MUST emit a diagnostic warning communicating that upstream metadata is being shadowed.
- **REQ-DIAG-2 (Non-Fatal Replacement)**: Shadowing an upstream model entry MUST NOT be treated as a validation failure or error.

### Non-Functional Requirements

- **REQ-NF-1 (Network Fault Resilience)**: Ephemeral network outages during catalog refresh MUST NOT break local execution if valid cached metadata within `maxStaleAge` is available.
- **REQ-NF-2 (Offline Operation)**: If configured with pinned metadata or purely local model definitions, the system MUST operate fully offline.
- **REQ-NF-3 (Memory Efficiency)**: Catalog lookups MUST be indexed by model identifier for $O(1)$ access.

### Success Criteria

1. Developers can define local models (e.g., `workstation-ollama/qwen3-coder:30b`) with specific context windows and reasoning capabilities without needing upstream registration.
2. In CI pipelines, pinned catalog mode yields 100% deterministic metadata resolution across identical commits.
3. Conformance fixtures covering local-only models, upstream overrides, and warning generation pass deterministically.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Software Engineers, Catalog Implementers, AI Execution Agents

This specification defines the catalog service, upstream models.dev integration protocol, caching strategies (`rolling` and `pinned`), and the deterministic local override mechanics for model metadata.

---

### 2. Catalog Ingestion & Storage

RAPcl does not maintain a static catalog database. It consumes dynamic data from [models.dev](https://models.dev/).

#### 2.1 Model Metadata Schema
```typescript
export interface ModelMetadata {
  id: string;
  name?: string;
  attachment?: boolean;
  reasoning?: boolean;
  tool_call?: boolean;
  temperature?: boolean;
  structured_output?: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  pricing?: {
    input?: number;
    output?: number;
    cachedInput?: number;
  };
}
```

---

### 3. Caching Modes & Lifecycles

#### 3.1 Rolling Mode
```json
{
  "catalog": {
    "source": "models.dev",
    "mode": "rolling",
    "refreshInterval": "24h",
    "refreshOnStartup": true,
    "maxStaleAge": "7d"
  }
}
```

```text
LoadCatalog(Rolling):
  1. Check local cache file.
  2. If cache absent:
       Fetch upstream models.dev API.
       Save to cache with timestamp.
  3. If cache present:
       If (now - cacheTimestamp) < refreshInterval:
         Serve cache.
       Else:
         Attempt background / inline upstream refresh.
         If refresh succeeds:
           Update cache and timestamp.
         If refresh fails:
           If (now - cacheTimestamp) < maxStaleAge:
             Log warning and serve stale cache.
           Else:
             Throw RAPclError("RAPCL_CATALOG_EXPIRED", "Catalog cache exceeded maxStaleAge and refresh failed")
```

#### 3.2 Pinned Mode
```json
{
  "catalog": {
    "source": "models.dev",
    "mode": "pinned",
    "revision": "a1b2c3d4e5f6"
  }
}
```
In pinned mode, the catalog fetches the immutable upstream archive for `revision` and freezes it indefinitely.

---

### 4. Local Override Precedence Algorithm

User-defined model specifications in `models.local.json` take absolute precedence over upstream metadata.

```text
applyLocalModelOverrides(upstreamCatalog, localModels):
  effectiveCatalog = clone(upstreamCatalog)
  For each [modelId, localDef] in localModels:
    If effectiveCatalog[modelId]:
      emitWarning("User-defined model '" + modelId + "' overrides metadata from models.dev.")
      effectiveCatalog[modelId] = deepMerge(effectiveCatalog[modelId], localDef)
    Else:
      effectiveCatalog[modelId] = localDef
  Return effectiveCatalog
```

- Local files are never overwritten by upstream downloads.
- Overrides are intentional and MUST NOT produce validation errors.

---

### 5. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Model Metadata Catalog and Local Overrides

  Scenario: Local model overrides upstream catalog entry with warning
    Given an upstream catalog entry for "openai/gpt-5.6" with contextWindow 128000
    And a local model entry in "models.local.json" for "openai/gpt-5.6" with contextWindow 256000
    When the effective model catalog is built
    Then the effective entry for "openai/gpt-5.6" has contextWindow 256000
    And a diagnostic warning is emitted notifying that upstream metadata was shadowed

  Scenario: Local-only custom model is registered in catalog
    Given an empty or upstream catalog missing "my-provider/custom-reasoner"
    And a local model entry for "my-provider/custom-reasoner" with reasoning true
    When the effective model catalog is built
    Then "my-provider/custom-reasoner" is present in the effective catalog
    And its reasoning property is true
    And no warning is emitted for new local models

  Scenario: Upstream refresh failure falls back to valid stale cache
    Given a cached catalog aged 3 days (within maxStaleAge 7 days)
    And an upstream network outage during refresh
    When the catalog is loaded in rolling mode
    Then the cached catalog is served successfully
    And execution continues without interruption
```
