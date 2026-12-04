# Technical Specification: Core Architecture (`PRD-CORE-ARCH`)

## Why

Consuming AI applications operate in diverse deployment environments, interacting with AI agents that execute in varied runtimes—ranging from local CLI scripts and daemon processes to containerized services, external orchestration engines (such as ORC), or remote agentic APIs.

Without an authoritative architectural boundary, configuration systems frequently suffer from boundary erosion—absorbing responsibilities for starting/stopping processes, supervising container lifecycles, managing queue workers, and orchestrating cognitive execution loops.

RAPcl establishes an explicit architectural boundary: it standardizes **how consuming applications discover, configure, and access agents**, while leaving **all agent execution, harness runtime mechanics, and process lifecycles to external runtimes**.

> **Canonical Responsibility Statement:**  
> RAPcl standardizes access to agents; it does not run them.

### Goals

1. **Strict Separation of Concerns**: Decouple consuming applications from concrete agent deployment topologies and process management.
2. **Standardized Access Metadata**: Provide declarative access configuration (command, endpoint, socket, protocol) needed by application-side adapters to establish communication with external harnesses.
3. **Orthogonal Provider and Harness**: Guarantee that inference provider configuration (which model/API backs the agent) and harness configuration (which mechanism executes the agent) vary independently.
4. **Zero Execution Overhead**: Enforce that RAPcl core never acts as a process supervisor, container manager, or job scheduler.

## What

The provider and variant requirements this architecture realizes (`REQ-PROV-*`, `REQ-VAR-*`, `REQ-RES-*` and their non-functional requirements) are defined in [resolution-and-merge.md](resolution-and-merge.md#what). The boundary requirements below come from the External Execution Boundary requirements.

### Functional Requirements

#### Access Adapter Specification
- **REQ-BND-1 (Access Configuration Contract)**: Agent definitions MUST be able to specify the access adapter or external harness reference needed by application-side adapters to reach the agent.
- **REQ-BND-2 (Decoupled Adapter Architecture)**: Consuming applications MUST interact with external agents through application-side adapters that interpret access configuration without embedding execution logic in RAPcl.

#### Provider vs. Harness Orthogonality
- **REQ-BND-3 (Independent Dimensions)**: A Provider MUST answer *"which inference backend backs this Agent?"*; a Harness or Access Adapter MUST answer *"through which execution mechanism does the application interact with this Agent?"*.
- **REQ-BND-4 (Cross-Combination Permitted)**:
  - The same Provider configuration MUST be usable by multiple Agents executing through different Harness types (e.g., OpenCode, ORC, local CLI).
  - The same Harness type MUST be able to execute Agents backed by different Providers.
  - Providers and Harnesses MUST NOT be collapsed into the same entity or abstraction.

#### Lifecycle Non-Interference
- **REQ-BND-5 (No Process Management)**: RAPcl MUST NOT start, stop, monitor, or restart external processes or containers.
- **REQ-BND-6 (No Supervision Trees)**: RAPcl MUST NOT maintain process tables, track PIDs, or implement watchdog health checks.

### Non-Functional Requirements

#### Boundary Integrity & Non-Goals
- **REQ-NF-1 (No Cognitive Loop Execution)**: RAPcl MUST NOT implement agent reasoning loops, tool sandboxing, or memory management.
- **REQ-NF-2 (No Job Scheduling)**: RAPcl MUST NOT manage worker pools, job queues, or autoscaling.
- **REQ-NF-3 (Interaction Mode Declarations)**: RAPcl MAY declare expected interaction contracts (e.g., stateless single-shot, session-based, workflow-managed) to assist application adapters, but MUST NOT store, manage, or supervise session states.
- **REQ-NF-4 (Architectural Decision Compliance)**: Every proposed feature MUST satisfy the Architectural Decision Test:
  - *Does it describe how an application discovers, resolves, configures, or accesses an agent?* -> Allowed.
  - *Does it implement how an agent loops, executes tools, schedules jobs, or manages runtime lifecycle?* -> Prohibited.

### Success Criteria

1. Consuming applications can resolve agent access parameters and inference providers without coupling the core configuration framework to external runtime lifecycles.
2. The core framework remains lightweight and free of process management, container daemons, or background workers.
3. The specification and documentation unambiguously state that RAPcl standardizes access rather than execution.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Architects, Software Engineers, AI Execution Agents

This document defines the technical architecture, data model, system boundaries, and structural invariants for the RAPcl configuration layer.

---

### 2. Architectural Model

RAPcl establishes a minimal two-tier architecture:

#### 2.1 Inference Tier (Configuration Resolution)
```text
Capabilities
     ↑
   Agents
     ↓
  Providers
     ↓
Models / Runtime
```

1. **Agent**: Reusable identity (the persona) referencing a Provider and declaring one or more Capabilities.
2. **Provider**: Named, complete inference configuration (API type, model, baseUrl, apiKey, timeout, variants).
3. **Model / Runtime**: Physical inference target.

There is no intermediate profile abstraction between Agent and Provider.
An Agent MAY declare Agent variants that run the same persona on another engine (see [2.3](#23-persona-engine-and-agent-variants)).

#### 2.2 System Access Architecture
```text
               Capabilities
                    ↑
Application ──►  RAPcl  ──►  Agent
                             │
            ┌────────────────┴────────────────┐
            ▼                                 ▼
         Provider                       Access Adapter
            ▼                                 ▼
      Inference API                    External Harness
                                              ▼
                                       Actual Execution
```

- **RAPcl describes**: What exists and how to access it (declarative contract).
- **External infrastructure executes**: Process supervision, loops, scheduling, and container lifecycles.

#### 2.3 Persona, Engine, and Agent Variants

| Term | Definition | Declared in |
| :--- | :--- | :--- |
| **Agent (persona)** | Who the Agent is: `name`, `description`, `instructions`, `capabilities`, `tools`, `skills`, `permissions`. | `agents.json` → `agents.<agent-id>` |
| **Engine** | What runs the persona: the harness (the Agent's `access`) plus the Provider, with an optional Provider variant. | `provider` and `access` of the Agent or of an Agent variant |
| **Agent variant** | A named engine swap for one Agent. The persona is unchanged. | `agents.json` → `agents.<agent-id>.variants.<variant-id>` |
| **Provider variant** | A named overlay of Provider fields (model, effort, timeout, headers, ...) inside one Provider. | `providers.json` → `providers.<provider-id>.variants.<variant-id>` |

```json
{
  "agents": {
    "todd": {
      "provider": "workstation-ollama",
      "name": "Todd",
      "description": "Testing agent.",
      "access": { "type": "command", "command": "codex" },
      "variants": {
        "agy-neon": {
          "provider": "google-antigravity-neon",
          "providerVariant": "high",
          "access": { "type": "command", "command": "agy" }
        },
        "big-model": { "providerVariant": "big" }
      }
    }
  }
}
```

An Agent variant accepts exactly three fields, all optional:

| Field | Meaning | Default when absent |
| :--- | :--- | :--- |
| `provider` | Provider ID of the engine (kebab-case). | The Agent's `provider`. |
| `providerVariant` | Variant of the Provider this Agent variant resolves to (kebab-case). | No Provider variant is applied. |
| `access` | Access definition of the engine, with the same contract as the Agent's `access`. | The Agent's `access`. |

Rules:

1. **Engine only**: An Agent variant swaps only the engine. `name`, `description`, `instructions`, `capabilities`, `tools`, `skills`, and `permissions` are always inherited from the Agent and MUST NOT appear in an Agent variant.
2. **Closed shape**: Any field other than `provider`, `providerVariant`, and `access` is invalid. Agent variants MUST NOT nest (`variants` inside an Agent variant is invalid).
3. **Identifiers**: Agent variant IDs, `provider`, and `providerVariant` are kebab-case identifiers.
4. **Provider variants do not swap engines**: A Provider variant only overlays fields of its own Provider. It MUST NOT change the harness or the Provider. Running one persona on another harness or Provider requires an Agent variant.
5. **Default engine**: An Agent reference without a variant uses the Agent's own `provider` and `access`. An Agent that declares no `variants` behaves exactly as it did before Agent variants existed.
6. **Discovery isolation**: Agent variants describe engines, so `listAgents` and `getAgent` MUST NOT expose them.

Limitations:

- **One engine per session**: A session starts with one variant. RAPcl defines no way to change the engine of a running session; selecting another variant means starting a new session.
- **Single level**: The reference grammar has one variant segment (`agent:<agent-id>#<variant>`). An Agent variant's ID therefore names the whole combination, including its Provider variant.

---

### 3. Configuration Files & Schemas

The configuration contract is divided across four files validated against Draft 2020-12 JSON Schemas:

| File | Primary Schema | Operational Scope |
| :--- | :--- | :--- |
| `providers.json` | `schema/providers.schema.json` | How inference is executed. |
| `agents.json` | `schema/agents.schema.json` | Which agents exist, their provider/capability references, and their Agent variants. |
| `capabilities.json` | `schema/capabilities.schema.json` | Reusable declarations of agent abilities. |
| `models.local.json` | `schema/models-local.schema.json` | User-owned model metadata additions and overrides. |

JSON is the normative interchange format.

---

### 4. Architectural Invariants

1. **No Profile Abstraction**: Agents reference Providers directly.
2. **No Provider Inheritance**: Providers MUST NOT extend or inherit from other Providers.
3. **No Agent Inheritance**: Agents MUST NOT extend or inherit from other Agents.
4. **No Capability Inheritance**: Capabilities MUST NOT extend or inherit from other Capabilities.
5. **No Variant Inheritance**: Provider variants exist strictly within the namespace of their parent Provider, and Agent variants within the namespace of their parent Agent. A variant of either kind MUST NOT inherit from, reference, or nest another variant of the same kind.
6. **Orthogonality of Provider and Harness**: Provider (inference backend) and Harness/Access Adapter (execution mechanism) vary independently and MUST NOT be collapsed into the same entity.
7. **External Execution**: Agents and Harnesses execute outside RAPcl. RAPcl does not manage process or container lifecycles.
8. **Pure Merging**: Resolution MUST NOT mutate stored configuration objects.
9. **Explicit Errors**: Requesting a non-existent Agent, Provider, Capability, or Variant MUST result in an immediate, explicit error.
10. **Secret Protection in Discovery**: Generic Agent discovery MUST expose public metadata and MUST NOT leak credentials, API keys, or private internal harness configurations.
11. **Agent Variants Swap Only the Engine**: An Agent variant MAY define only `provider`, `providerVariant`, and `access`. The persona is inherited from the Agent and MUST NOT be redefined by a variant.
12. **Provider Variants Never Swap the Engine**: A Provider variant overlays fields of its own Provider and MUST NOT change the harness or the Provider.
13. **One Engine per Session**: The engine is selected when a session starts. Changing the variant means starting a new session.

---

### 5. Architectural Decision Test

For every proposed feature, evaluate:
- *Does this describe how an application discovers, resolves, configures, or accesses an Agent or Provider?*  
  -> **Allowed** in RAPcl.
- *Does this answer how an Agent or Harness actually executes, loops, schedules, restarts, or orchestrates work?*  
  -> **Prohibited** in RAPcl; belongs to external runtimes.

---

### 6. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Core Architecture and Invariants

  Scenario: Providers cannot inherit from other providers
    Given a configuration file "providers.json" with a provider defining an inheritance property
    When the configuration is validated against schema and semantic rules
    Then validation MUST fail with an architectural violation error

  Scenario: Resolution is purely functional and does not mutate stored state
    Given a configured provider "openai-reasoner" with timeout 300
    When resolution is performed with runtime override timeout 600
    Then the returned EffectiveProvider has timeout 600
    And the stored provider "openai-reasoner" maintains timeout 300

  Scenario: Requesting an unknown entity fails explicitly
    Given a configured workspace with agent "sentinel"
    When invocation reference "agent:unknown-agent" is resolved
    Then resolution MUST fail with error code "RAPCL_AGENT_NOT_FOUND"
    And silent fallbacks MUST NOT occur

  Scenario: An Agent variant swaps the engine and keeps the persona
    Given an agent "todd" with provider "local-ollama", command access "codex", and instructions "Act as Todd."
    And agent "todd" defines variant "agy-neon" with provider "antigravity" and command access "agy"
    When invocation reference "agent:todd#agy-neon" is resolved
    Then the engine uses provider "antigravity" and command access "agy"
    And the name, description, instructions, and capabilities are those of agent "todd"

  Scenario: An Agent variant cannot redefine the persona
    Given an agent "todd" defining variant "agy-neon" with field "instructions"
    When the configuration is validated against schema and semantic rules
    Then validation MUST fail with error code "RAPCL_INVALID_CONFIGURATION"

  Scenario: Agent variants cannot nest
    Given an agent "todd" defining variant "agy-neon" that itself defines "variants"
    When the configuration is validated against schema and semantic rules
    Then validation MUST fail with error code "RAPCL_INVALID_CONFIGURATION"
```
