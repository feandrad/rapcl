# RAPcl Terminology

This document defines the normative terms and conceptual distinctions used throughout the RAPcl (Reusable Agent/Provider Configuration Layer) specification and reference implementations.

The key words "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "NOT RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in BCP 14 [RFC 2119] [RFC 8174] when, and only when, they appear in all capitals.

---

## 1. Core Architectural Entities

### 1.1 Provider
A named, self-contained inference configuration. A Provider contains all static parameters (transport type, base URL, default model, authentication references, timeouts, default headers, vendor options) required to communicate with an inference backend.
- A Provider MUST be complete and independently resolvable.
- A Provider MUST NOT inherit from or extend another Provider.
- A Provider is identified by a stable kebab-case string (`ProviderId`).

### 1.2 Variant
A named overlay defined strictly within the scope of a single Provider. A Variant specifies a delta of configuration properties (such as reasoning effort, temperature, timeout, alternative model, or token limits) to apply over its parent Provider.
- A Variant belongs to exactly one Provider.
- The identity of a Variant is the composite tuple `(ProviderId, VariantId)`.
- A Variant MUST NOT exist in a global registry.
- A Variant MUST NOT inherit from or reference another Variant.
- A Variant is an overlay and cannot be resolved as a standalone Provider without its parent Provider.

### 1.3 Agent
A named execution entity that references an underlying Provider and declares one or more Capabilities.
- An Agent references a single Provider by its `ProviderId`.
- An Agent declares zero or more Capabilities by their `CapabilityId`s.
- An Agent MAY contain application-specific metadata (such as prompt instructions, tool lists, permissions, or system context). RAPcl standardizes the reference and resolution structure, not the internal agent runtime logic.
- An Agent MUST NOT inherit from or extend another Agent.

### 1.4 Capability
A global, reusable declaration of a functional ability exposed by an Agent to consumers (for example, `code-review` or `repository-editing`).
- Capabilities describe *what* an Agent can do, not *how* the underlying inference or tools are executed.
- Capabilities are global definitions to allow multiple Agents to declare identical capabilities without repeating metadata.
- A Capability definition is small and declarative.
- A Capability MUST NOT inherit from or extend another Capability.
- Specialized capabilities MUST be defined as separate, complete Capability definitions (e.g., `code-review` vs `code-review-specialized`).

### 1.5 Harness (External Execution Runtime)
An external system, process, container, or script responsible for executing an Agent's internal runtime logic, reasoning loops, or tool interactions (for example, OpenCode, an ORC script, a local CLI process, or a dedicated daemon).
- Harnesses execute entirely outside RAPcl.
- RAPcl MUST NOT manage the lifecycle, process supervision, scheduling, or container orchestration of a Harness.
- RAPcl describes only the access configuration needed by an application-side adapter to reach the Harness.

### 1.6 Access Adapter
The application-side configuration or client component used to communicate with an external Harness or runtime (e.g., specifying transport mechanisms, commands, sockets, HTTP endpoints, or protocols).

### 1.7 Orthogonality of Provider and Harness
A Provider specifies the *inference and model backend*; a Harness specifies the *execution mechanism*.
- A single Provider may be used by multiple Agents executing through completely different Harnesses.
- A single Harness type may operate multiple Agents backed by distinct Providers.
- Provider and Harness are orthogonal dimensions and MUST NOT be collapsed into the same abstraction.

---

## 2. Configuration vs. Runtime Representations

RAPcl maintains a strict conceptual separation between normalized static configuration objects and materialized runtime descriptors.

| Conceptual Domain | Configuration Type (Static / Normalized) | Runtime / Resolved Type (Materialized / Ephemeral) |
| :--- | :--- | :--- |
| **Provider** | `ProviderDefinition` | `EffectiveProvider` |
| **Variant** | `VariantDefinition` | Merged into `EffectiveProvider` |
| **Agent** | `AgentDefinition` | `AgentDescriptor` |
| **Capability** | `CapabilityDefinition` | `CapabilityDescriptor` |

### 2.1 ProviderDefinition
The raw, static configuration of a Provider as parsed from `providers.json`, including its optional map of `VariantDefinition` overlays.

### 2.2 VariantDefinition
The raw configuration overlay dictionary stored under `providers[<id>].variants[<variant-id>]`.

### 2.3 EffectiveProvider
An ephemeral, fully-resolved Provider configuration produced by deterministically merging:
```text
EffectiveProvider = ProviderDefinition ⊕ VariantDefinition? ⊕ RuntimeOverrides?
```
- An `EffectiveProvider` is created per resolution or invocation.
- Producing an `EffectiveProvider` MUST NOT mutate the stored `ProviderDefinition` or `VariantDefinition`.

### 2.4 AgentDefinition
The static configuration of an Agent as parsed from `agents.json`, containing its `provider` ID, human-readable name, description, and list of referenced `CapabilityId` strings.

### 2.5 AgentDescriptor
The materialized, consumer-facing runtime representation of an Agent.
- The `AgentDescriptor` includes the Agent ID, name, description, and a list of fully materialized `CapabilityDescriptor` objects.
- An `AgentDescriptor` MUST NOT expose internal inference details, secrets, API keys, credentials, or internal provider connection strings.

### 2.6 CapabilityDefinition
The static configuration of a Capability as parsed from `capabilities.json`, defining its ID, human-readable name, and description.

### 2.7 CapabilityDescriptor
The consumer-facing runtime representation of a Capability, containing its ID, display name, and functional description.

### 2.8 RuntimeOverrides
A structured, caller-supplied dictionary of overrides provided at invocation time. RuntimeOverrides represent the most specific layer in the configuration hierarchy and take precedence over Provider and Variant settings.

---

## 3. Invocation Terms

### 3.1 Invocation Reference
A string reference specifying an execution target. An invocation reference is either:
1. An **Agent Reference** (e.g., `agent:sentinel` or `agent:sentinel#high`), or
2. A **Direct Model Reference** (e.g., `openai/gpt-5.6` or `openai/gpt-5.6#high`).

### 3.2 Canonical Form
The standardized, non-abbreviated syntax representation. For Agent references, the canonical prefix is `agent:`.

### 3.3 Shorthand Form
An abbreviated syntax alias. For Agent references, the prefix `a:` is recognized as a shorthand alias and MUST normalize to `agent:` before resolution.

### 3.4 Direct Model Reference
An OpenCode-style model reference of the form `<provider>/<model>[#<variant>]`. Direct model references target a specific model directly without routing through an Agent definition.

---

## 4. Model Catalog and Metadata Terms

### 4.1 Upstream Model Catalog
An external database of model specifications, capabilities, and pricing fetched from [models.dev](https://models.dev/). RAPcl does not own or vendor a static copy of this database.

### 4.2 Local Model Metadata (`models.local.json`)
A user-owned configuration file defining local model specifications, missing models, or explicit overrides for upstream model metadata.

### 4.3 Effective Model Catalog
The combined model metadata resulting from applying local model metadata over upstream catalog data:
```text
Effective Model Catalog = Upstream Catalog ⊕ Local Model Metadata
```
Local definitions deterministically shadow upstream definitions with a diagnostic warning.

### 4.4 Catalog Modes
- **Rolling Mode**: The catalog is dynamically fetched from upstream, cached locally, and refreshed according to a configured interval (`refreshInterval`) with a maximum stale tolerance (`maxStaleAge`).
- **Pinned Mode**: The catalog is pinned to a fixed, immutable upstream revision identifier for reproducible environments (such as CI and production).
