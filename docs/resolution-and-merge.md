# Technical Specification: Resolution and Merge Semantics (`PRD-RESOLUTION-MERGE`)

## Why

Consuming AI applications frequently switch between inference backends—such as local self-hosted models (e.g., via Ollama or vLLM) and hosted cloud APIs (e.g., OpenAI, Anthropic, OpenRouter). Furthermore, within a given backend, different tasks require specific runtime settings (such as reasoning effort, temperatures, or execution timeouts).

In many systems, configuring these variations leads to bloated configuration files, complex multi-level inheritance graphs, or error-prone duplication.

RAPcl establishes a minimal, robust abstraction: a **Provider** represents a complete, named inference configuration, and **Variants** provide single-level, provider-scoped overlays that avoid inheritance complexity.

### Goals

1. **Named Execution Configurations**: Enable declaring reusable, named inference backends that bundle transport type, base URLs, default models, credentials, and timeouts.
2. **Local and Cloud Neutrality**: Provide a uniform configuration model regardless of whether inference executes locally, on a private cluster, or in the public cloud.
3. **Controlled Overlays via Variants**: Allow providers to define named deltas (e.g., `high`, `fast`, `coding`) without introducing deep inheritance hierarchies or global namespace collisions.
4. **Deterministic Merge Mechanics**: Ensure configuration resolution follows strict, immutable precedence rules with predictable failure on missing targets.

## What

### Functional Requirements

#### Provider Configuration
- **REQ-PROV-1 (Self-Contained Provider)**: Each Provider configuration MUST be self-contained and independently resolvable, defining at minimum a backend `type` and a default `model`.
- **REQ-PROV-2 (No Provider Inheritance)**: A Provider MUST NOT inherit from or extend another Provider (`extends` is prohibited).
- **REQ-PROV-3 (Cloud and Local Support)**: Providers MUST support standard configuration attributes across cloud and local engines (`baseUrl`, `apiKey`, `timeout`, `headers`, and backend-specific parameters).
- **REQ-PROV-4 (Environment Interpolation)**: The system MUST support environment variable interpolation (e.g., `${OPENAI_API_KEY}`) within provider properties.

#### Provider-Scoped Variants
- **REQ-VAR-1 (Scoped Identity)**: A Variant MUST belong strictly to the namespace of its parent Provider. The identity of a Variant is the composite tuple `(provider-id, variant-id)`.
- **REQ-VAR-2 (No Global Namespace Collisions)**: Identical variant names (such as `high` or `fast`) MAY exist under different Providers without conflict.
- **REQ-VAR-3 (No Variant Inheritance)**: A Variant MUST NOT inherit from, reference, or extend another Variant.
- **REQ-VAR-4 (Overlay Properties)**: A Variant MUST contain only delta configuration properties applicable over its parent Provider.

#### Resolution & Ephemeral Configuration
- **REQ-RES-1 (Three-Tier Precedence)**: The effective configuration MUST resolve following strict precedence:
  ```text
  EffectiveProvider = ProviderDefinition ⊕ VariantDefinition? ⊕ RuntimeOverrides?
  ```
- **REQ-RES-2 (Immutable Resolution)**: Resolution MUST be a pure function that returns an ephemeral `EffectiveProvider` and never mutates stored Provider or Variant definitions.
- **REQ-RES-3 (Explicit Failure)**: If an invocation references a non-existent Provider or Variant, resolution MUST immediately fail with an explicit, standardized error code. Silent fallbacks are prohibited.

### Non-Functional Requirements

- **REQ-NF-1 (Structural Simplicity)**: The configuration model MUST prevent circular dependencies by making inheritance graphs structurally impossible to represent.
- **REQ-NF-2 (Deterministic Merge Semantics)**:
  - Scalar properties MUST overwrite previous values.
  - Plain objects MUST merge recursively.
  - Arrays MUST replace previous arrays entirely.
- **REQ-NF-3 (Zero Global State Mutation)**: Merging configurations MUST never pollute global application state or persistent configuration files.

### Success Criteria

1. Developers can define complex inference setups (e.g., local Ollama with `fast` and `coding` variants alongside cloud OpenAI with `high` reasoning) without repeating base URLs or tokens.
2. Runtime resolution produces identical `EffectiveProvider` payloads across different programming language implementations.
3. Conformance fixtures for basic providers, variants, runtime overrides, and same-name variants across different providers pass deterministically.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Software Engineers, Runtime Implementers, AI Execution Agents

This specification defines the exact mechanics, precedence hierarchy, property merge rules, and error conditions governing how an invocation reference resolves to an ephemeral `EffectiveProvider`. For an Agent reference it also defines how the engine (Provider, Provider variant, and access) is selected; see [`core-architecture.md` §2.3](core-architecture.md#23-persona-engine-and-agent-variants).

---

### 2. Precedence Hierarchy

An `EffectiveProvider` is produced by applying overlays in strict order:

```text
ProviderDefinition
       ↓
VariantDefinition (optional)
       ↓
RuntimeOverrides (optional)
       ↓
EffectiveProvider
```

```text
EffectiveProvider = ProviderDefinition ⊕ VariantDefinition? ⊕ RuntimeOverrides?
```

The most specific layer wins for conflicting scalar values.

#### 2.1 Engine Selection Precedes the Merge

For an Agent reference, the `ProviderDefinition` and the `VariantDefinition` of the merge above are chosen by engine selection:

| Reference | Provider | Provider variant | Access |
| :--- | :--- | :--- | :--- |
| `agent:X` | `X.provider` | none | `X.access` |
| `agent:X#V`, `V` is an Agent variant of `X` | `V.provider`, else `X.provider` | `V.providerVariant`, else none | `V.access`, else `X.access` |
| `agent:X#V`, `V` is not an Agent variant of `X` | `X.provider` | `V` | `X.access` |

- An Agent variant and a variant of the Agent's Provider MAY share a name. The Agent variant wins.
- An Agent variant never contributes fields to the `EffectiveProvider`. It only selects which Provider and Provider variant are merged, and which access is used.
- A Provider variant only overlays Provider fields. It never changes the Provider or the access.
- A direct model reference (`<provider>/<model>#<variant>`) never consults Agent variants.
- The engine is selected once, when a session starts. Selecting another variant means starting a new session.

---

### 3. Merge Mechanics

The merge operation `A ⊕ B` is defined as:

1. **Primitive / Scalar Values**:
   - If a key exists in `B` and is a primitive (string, number, boolean), `B[key]` replaces `A[key]`.
2. **Plain Objects / Dictionaries**:
   - If both `A[key]` and `B[key]` are plain objects, they are merged recursively (`A[key] ⊕ B[key]`).
3. **Arrays**:
   - If `B[key]` is an array, `B[key]` completely replaces `A[key]`. Arrays are never concatenated or deduplicated.
4. **Absent Keys**:
   - If a key exists only in `A`, `A[key]` is preserved in the result.
   - If a key exists only in `B`, `B[key]` is included in the result.
5. **Null Values**:
   - `null` has no special deletion semantics. It is accepted only where allowed by the target schema.
6. **Immutability**:
   - Neither `A` nor `B` is mutated. The result is a newly allocated object.

---

### 4. Resolution Algorithm

Given workspace configuration `C`, invocation string `R`, and optional runtime overrides `O`:

```text
resolveInvocation(C, R, O):
  1. parsed = parseInvocation(R)
  2. If parsed.type == "agent":
       agentDef = C.agents[parsed.target]
       If not agentDef:
         throw RAPclError("RAPCL_AGENT_NOT_FOUND", "Agent not found: " + parsed.target)
       If agentDef.variants is not a valid Agent variants declaration:
         throw RAPclError("RAPCL_INVALID_CONFIGURATION", "Invalid variants on agent: " + parsed.target)
       # Default engine: the Agent's own provider and access; the requested
       # variant, if any, names a variant of that provider.
       providerId = agentDef.provider
       variantId = parsed.variant
       access = agentDef.access
       # Agent-variant step: an Agent variant swaps the engine. It runs before
       # the provider-variant step (6) and wins over a provider variant of the
       # same name.
       If parsed.variant is provided and agentDef.variants[parsed.variant] exists:
         agentVariant = agentDef.variants[parsed.variant]
         providerId = agentVariant.provider or agentDef.provider
         variantId = agentVariant.providerVariant   # absent means no provider variant
         access = agentVariant.access or agentDef.access
       providerDef = C.providers[providerId]
       If not providerDef:
         throw RAPclError("RAPCL_PROVIDER_NOT_FOUND", "Provider not found: " + providerId)
  3. If parsed.type == "model":
       providerId = parsed.provider
       providerDef = C.providers[providerId]
       If not providerDef:
         # Dynamic or synthetic provider fallback with default settings
         providerDef = createSyntheticProvider(parsed.provider, parsed.model)
       variantId = parsed.variant
  4. base = clone(providerDef)
  5. delete base.variants  # Variants are not part of EffectiveProvider
  6. If variantId is provided:
       If not providerDef.variants or not providerDef.variants[variantId]:
         # For an Agent reference whose Agent declares variants, the message
         # also lists that Agent's variant IDs.
         throw RAPclError("RAPCL_VARIANT_NOT_FOUND", "Variant '" + variantId + "' not found in provider '" + providerId + "'")
       variantOverlay = providerDef.variants[variantId]
       base = deepMerge(base, variantOverlay)
  7. If O is provided and non-empty:
       base = deepMerge(base, O)
  8. Return base as EffectiveProvider
```

For an Agent reference, the resolved invocation also reports the selected engine: the Provider ID, the Agent variant (when the requested variant is one), and the Provider variant that was merged (when any). The access selected in step 2 is private to trusted callers and is returned by the access API, not by discovery.

#### 4.1 Agent Variants Declaration

A valid Agent variants declaration, as required by step 2, is an object whose keys are kebab-case identifiers and whose values are objects in which `provider` and `providerVariant`, when present, are kebab-case identifiers. An invalid declaration fails every resolution of that Agent, including `agent:X` without a variant.

Configuration validation (JSON Schema, `rapcl doctor`, `validateConfig`) is stricter than resolution and MUST additionally reject:

- any field of an Agent variant other than `provider`, `providerVariant`, and `access`, including a nested `variants`;
- a `provider` that does not exist in `providers.json`;
- a `providerVariant` that does not exist in the Provider the Agent variant resolves to (its own `provider`, else the Agent's);
- an `access` that violates the access contract of the Agent's own `access`.

---

### 5. Standardized Error Codes

| Error Code | Trigger Condition |
| :--- | :--- |
| `RAPCL_AGENT_NOT_FOUND` | Referenced agent ID does not exist in `agents.json`. |
| `RAPCL_PROVIDER_NOT_FOUND` | The Agent, or the Agent variant selected by the reference, references a provider ID not present in `providers.json`. |
| `RAPCL_VARIANT_NOT_FOUND` | Requested variant ID is neither an Agent variant of the referenced Agent nor a variant of the target provider, or the selected Agent variant names a `providerVariant` that does not exist under its provider. When the Agent declares variants, the message lists them. |
| `RAPCL_CAPABILITY_NOT_FOUND` | Agent references a capability ID not defined in `capabilities.json`. |
| `RAPCL_INVALID_REFERENCE` | Invocation reference fails syntactic or lexical validation. |
| `RAPCL_INVALID_CONFIGURATION` | A configuration file violates its JSON Schema or cross-file constraints, including an invalid Agent variants declaration ([4.1](#41-agent-variants-declaration)). |

---

### 6. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Resolution and Merge Mechanics

  Scenario: Agent with variant resolution merges cleanly
    Given a provider "openai-reasoner" with model "gpt-5.6" and timeout 300
    And provider defines variant "high" with effort "high" and timeout 600
    And an agent "sentinel" referencing "openai-reasoner"
    When invocation "agent:sentinel#high" is resolved
    Then the resulting EffectiveProvider has:
      | field   | value         |
      | type    | openai        |
      | model   | gpt-5.6       |
      | effort  | high          |
      | timeout | 600           |
    And the "variants" dictionary is removed from EffectiveProvider

  Scenario: Runtime overrides take top precedence
    Given a provider "local-coder" with timeout 900
    And an agent "coder" referencing "local-coder"
    When invocation "agent:coder" is resolved with runtime override timeout 1200
    Then the resulting EffectiveProvider has timeout 1200

  Scenario: Missing variant produces explicit error
    Given a provider "local-coder" without a variant "ultra"
    And an agent "coder" referencing "local-coder"
    When invocation "agent:coder#ultra" is resolved
    Then resolution MUST fail with code "RAPCL_VARIANT_NOT_FOUND"

  Scenario: Agent variant swaps provider and access
    Given a provider "local-ollama" with model "qwen"
    And a provider "antigravity" with model "gemini-flash" defining variant "high" with model "gemini-neon-high"
    And an agent "todd" referencing "local-ollama" with command access "codex"
    And agent "todd" defines variant "agy-neon" with provider "antigravity", providerVariant "high", and command access "agy"
    When invocation "agent:todd#agy-neon" is resolved
    Then the resulting EffectiveProvider has:
      | field | value            |
      | type  | google           |
      | model | gemini-neon-high |
    And the resolved provider ID is "antigravity"
    And the access of the engine is command "agy"

  Scenario: Agent variant inherits the provider and access it does not define
    Given a provider "local-ollama" with model "qwen" defining variant "big" with model "qwen-big"
    And an agent "todd" referencing "local-ollama" with command access "codex"
    And agent "todd" defines variant "big-model" with providerVariant "big"
    When invocation "agent:todd#big-model" is resolved
    Then the resulting EffectiveProvider has model "qwen-big"
    And the access of the engine is command "codex"

  Scenario: Variant that is not an Agent variant falls back to the provider variant
    Given a provider "local-ollama" defining variant "high" with model "qwen-high"
    And an agent "todd" referencing "local-ollama" that defines variant "agy-neon"
    When invocation "agent:todd#high" is resolved
    Then the resulting EffectiveProvider has model "qwen-high"
    And the resolved provider ID is "local-ollama"

  Scenario: Agent variant wins over a provider variant of the same name
    Given a provider "local-ollama" defining variant "high"
    And an agent "todd" referencing "local-ollama" that defines variant "high" with provider "antigravity"
    When invocation "agent:todd#high" is resolved
    Then the resolved provider ID is "antigravity"
    And provider "local-ollama" variant "high" is not applied

  Scenario: Unknown variant lists the Agent's variants
    Given a provider "local-ollama" without a variant "nope"
    And an agent "todd" referencing "local-ollama" that defines variants "agy-neon" and "big-model"
    When invocation "agent:todd#nope" is resolved
    Then resolution MUST fail with code "RAPCL_VARIANT_NOT_FOUND"
    And the error message names "agy-neon" and "big-model"

  Scenario: Agent variant referencing an unknown provider fails explicitly
    Given an agent "todd" defining variant "orphan" with provider "non-existent-provider"
    When invocation "agent:todd#orphan" is resolved
    Then resolution MUST fail with code "RAPCL_PROVIDER_NOT_FOUND"

  Scenario: Invalid Agent variants declaration fails every resolution of the Agent
    Given an agent "todd" defining a variant with identifier "Agy_Neon"
    When invocation "agent:todd" is resolved
    Then resolution MUST fail with code "RAPCL_INVALID_CONFIGURATION"

  Scenario: Array properties are replaced entirely rather than appended
    Given a provider with headers `["X-Custom: A", "X-Custom: B"]`
    And a variant with headers `["X-Custom: C"]`
    When the variant overlay is resolved
    Then the effective headers list is `["X-Custom: C"]`
```
