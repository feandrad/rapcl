# RAPCL

**Reusable Agent/Provider Contract Layer**

Part of the **Hive** agentic engineering ecosystem — **RAPCL** is a portable, implementation-agnostic standard for discovering, resolving, configuring, and accessing AI agents, inference providers, models, variants, and harnesses.

It defines a common contract for Agent and Harness discovery, resolution, configuration, and access. It is not a daemon, service, runtime, scheduler, or execution engine.

The project is **spec-first**: the specification, schemas, examples, and conformance fixtures define the contract. SDKs, adapters, CLIs, and runtimes should conform to that contract rather than redefine it.

> **Status:** Version `0.2.2` (Pre-1.0). The formal specifications, JSON Schemas, canonical examples, conformance test suite, Go administrative CLI (`cmd/rapcl`), and TypeScript reference implementation (`@rapcl/core`) are established. See [CHANGELOG.md](CHANGELOG.md) for release notes.

> **Canonical Responsibility Statement:**  
> RAPCL standardizes access to agents; it does not run them. It defines how applications identify, discover, configure, resolve, and access externally executed agents, while leaving agent execution, harness behavior, orchestration, and lifecycle management to external runtimes.

---

## Specifications and Schemas

The normative RAPCL specifications and schemas are organized under [`docs/`](docs/) and [`schema/`](schema/):

- **Technical Specifications ([`docs/`](docs/))**:
  - **[Core Architecture](docs/core-architecture.md)**: Two-tier architectural model, configuration files, Agent variants, architectural invariants, and external execution boundary (`REQ-BND-*`).
  - **[Invocation Grammar & Normalization](docs/invocation-grammar.md)**: EBNF grammar, lexical rules, normalization algorithm, and parsing contracts (`REQ-INV-*`).
  - **[Resolution & Merge Semantics](docs/resolution-and-merge.md)**: Provider/Variant rules (`REQ-PROV-*`, `REQ-VAR-*`, `REQ-RES-*`), engine selection, 3-tier merge algorithm (`Provider ⊕ Variant ⊕ Overrides`), and error codes.
  - **[Agent Discovery API](docs/agent-discovery-api.md)**: Discovery interfaces, capability materialization algorithm, and secret redaction filter (`REQ-DISC-*`, `REQ-SEC-*`).
  - **[Agent Access Adapter Contract](docs/access-adapter-contract.md)**: Transport types (`command`, `http`, `socket`, `custom`), `getAgentAccess` API, and discovery isolation (`REQ-ACC-*`).
  - **[Model Catalog Service](docs/model-catalog-service.md)**: Dynamic catalog ingestion, rolling vs. pinned caching strategies, and local override precedence (`REQ-CAT-*`).
  - **[Terminology & Entity Model](docs/terminology.md)**: Normative terminology separating static configuration objects (`ProviderDefinition`, `AgentDefinition`) from runtime descriptors (`EffectiveProvider`, `AgentDescriptor`).

- **JSON Schemas (Draft 2020-12) ([`schema/`](schema/))**:
  - [`schema/providers.schema.json`](schema/providers.schema.json)
  - [`schema/agents.schema.json`](schema/agents.schema.json)
  - [`schema/capabilities.schema.json`](schema/capabilities.schema.json)
  - [`schema/models-local.schema.json`](schema/models-local.schema.json)
  - [`schema/harnesses.schema.json`](schema/harnesses.schema.json)

- **Conformance Test Suite ([`conformance/`](conformance/))**: Valid and invalid test fixtures with expected outputs and error definitions.


## Why RAPcl?

Different applications often need the same underlying concepts:

- named inference configurations;
- reusable provider settings;
- local and cloud inference;
- model selection;
- runtime variants such as `high`, `fast`, or `long-context`;
- agents that reuse those inference configurations;
- runtime overrides;
- model capability metadata;
- user-defined model metadata overrides;
- access metadata for external execution harnesses.

Without a shared layer, every project tends to invent its own configuration format, discovery conventions, and resolution rules.

RAPcl aims to make that layer reusable.

### Core abstraction

For inference configuration resolution:

```text
Agent
  ↓
Provider
  ↓
Model / Runtime
```

There is no additional profile abstraction between Agent and Provider.

For system access and external execution:

```text
              Capabilities
                   ↑
Application → RAPcl → Agent
                   │
          ┌────────┴────────┐
          ↓                 ↓
      Provider        Access Adapter
          ↓                 ↓
     Model/API       External Harness
                           ↓
                    Actual Execution
```

---

## Core concepts

### Provider

A **Provider** is a named, complete inference configuration.

In RAPcl, `provider` does not mean only the API vendor. It means a reusable execution configuration that contains everything required to identify and configure an inference backend.

For example:

```json
{
  "providers": {
    "openai-reasoner": {
      "type": "openai",
      "model": "gpt-5.6",
      "apiKey": "${OPENAI_API_KEY}",
      "timeout": 300
    },

    "local-coder": {
      "type": "openai-compatible",
      "baseUrl": "http://localhost:11434/v1",
      "model": "some-coding-model",
      "timeout": 900
    }
  }
}
```

Conceptually:

```text
provider ID
    ↓
complete inference configuration
```

while:

```text
type
    ↓
transport / backend implementation
```

A consuming application should not need to care whether inference is local, remote, self-hosted, or cloud-hosted.

Providers do **not** inherit from other Providers.

A Provider is a complete base configuration and must be independently resolvable.

---

## Variants

RAPcl has two kinds of variant, and both are selected with the same `#<variant>` segment:

- a **Provider Variant** overlays fields of one Provider (model, effort, timeout, ...). It never changes the harness or the Provider;
- an **Agent Variant** swaps the engine of one Agent (its harness and its Provider) and keeps the persona. See [Agent variants](#agent-variants).

In this document, "Variant" alone means a Provider Variant.

Variants are optional, named overlays belonging to a Provider.

They are defined directly inside the Provider namespace:

```json
{
  "providers": {
    "openai-reasoner": {
      "type": "openai",
      "model": "gpt-5.6",
      "apiKey": "${OPENAI_API_KEY}",
      "timeout": 300,

      "variants": {
        "high": {
          "effort": "high"
        },

        "fast": {
          "effort": "low",
          "timeout": 120
        }
      }
    }
  }
}
```

The identity of a Variant is therefore:

```text
(provider-id, variant-id)
```

`high` does not need to be globally unique.

This is valid:

```text
openai-reasoner#high
local-coder#high
another-provider#high
```

because each Variant belongs to a different Provider namespace.

### Variant rules

A Variant:

- belongs to exactly one Provider;
- is an overlay, not a standalone Provider;
- overlays only fields of its own Provider (model, effort, timeout, headers, ...);
- cannot change the harness (`access`) or the Provider of an Agent: that is what an [Agent Variant](#agent-variants) is for;
- cannot reference another Variant;
- cannot extend another Provider;
- applies only to the current resolution/invocation;
- must never mutate the persistent Provider configuration.

Resolution is always one level:

```text
Variant
   ↓
Provider
```

Never:

```text
Variant → Variant → Provider
Provider → Provider
```

This intentionally eliminates inheritance graphs and cycle detection from the configuration language.

---

## Agents

Agents reference Providers directly.

Example:

```json
{
  "agents": {
    "sentinel": {
      "provider": "openai-reasoner",
      "name": "Sentinel",
      "description": "General-purpose reasoning and analysis agent.",
      "capabilities": [
        "code-review"
      ]
    },

    "coding-agent": {
      "provider": "local-coder",
      "name": "Coding Agent",
      "description": "Software engineering agent.",
      "capabilities": [
        "code-generation",
        "code-review",
        "repository-editing"
      ]
    }
  }
}
```

Agents may contain application-specific configuration such as:

- instructions;
- tools;
- skills;
- permissions;
- context;
- capability restrictions;
- orchestration behavior.

Those concerns remain independent from Provider and model resolution.

---

## Agent access adapters

RAPcl defines how applications configure and access externally executed agents.

> **Canonical Responsibility Statement:**  
> RAPcl standardizes access to agents; it does not run them.

An agent definition can declare an optional `access` block specifying the transport needed by an application-side adapter to establish communication with the external runtime or harness:

```json
{
  "agents": {
    "tim-drake": {
      "provider": "workstation-ollama",
      "name": "Tim Drake",
      "description": "Opportunistic software engineering agent.",
      "access": {
        "type": "command",
        "command": "orc"
      }
    },
    "remote-reviewer": {
      "provider": "openai-reasoner",
      "name": "Remote Reviewer",
      "description": "Remote review agent accessible via HTTP daemon.",
      "access": {
        "type": "http",
        "endpoint": "http://127.0.0.1:9000"
      }
    }
  }
}
```

### Supported Transports

1. **`command`**: Spawns a local executable or CLI harness (e.g. `orc`, `opencode`).
   - `command`: executable path or name (required string).
   - `args`: command-line arguments (optional array of strings).
2. **`http`**: Communicates with a network daemon or remote service.
   - `endpoint`: HTTP/HTTPS endpoint URL (required string).
3. **`socket`**: Connects via local IPC Unix domain socket.
   - `path`: filesystem path to the socket (required string).
4. **`custom`**: Connects via a domain-specific or proprietary adapter.
   - `adapter`: adapter identifier (required string).
   - `config`: arbitrary adapter parameters (optional object).

### Security and Discovery Isolation

Access configuration is strictly private to trusted callers:
- **`listAgents(config)`** and **`getAgent(config, agentId)`** materialize public `AgentDescriptor` objects and **never** expose the `access` block.
- **`getAgentAccess(config, agentId)`** must be called explicitly by trusted application-side adapters to retrieve connection parameters. `getAgentAccess(config, agentId, variantId)` returns the access of the engine that variant selects (see [Agent variants](#agent-variants)).

### Orthogonality

Provider configuration (inference models, keys, timeouts) and Access Adapter configuration (command, endpoint, socket) are completely orthogonal dimensions:
- The same provider can back agents using different access transports.
- Different agents using the same access adapter can be backed by different inference providers.
- RAPcl never manages process lifecycles (`pid`, `restart`, `container`).

---

## Capabilities

Capabilities are global, reusable definitions describing what an Agent can do.

They are intentionally separate from Agent configuration so that multiple Agents can reference the same capability without duplicating its description.

Example:

```json
{
  "capabilities": {
    "code-review": {
      "name": "Code Review",
      "description": "Analyze source code for defects, risks, and improvement opportunities."
    },

    "repository-editing": {
      "name": "Repository Editing",
      "description": "Modify files inside a source repository."
    },

    "code-generation": {
      "name": "Code Generation",
      "description": "Generate source code from requirements."
    }
  }
}
```

Agents reference capability IDs:

```json
{
  "agents": {
    "coding-agent": {
      "provider": "local-coder",
      "name": "Coding Agent",
      "description": "Software engineering agent.",
      "capabilities": [
        "code-generation",
        "code-review",
        "repository-editing"
      ]
    },

    "review-agent": {
      "provider": "openai-reasoner",
      "name": "Review Agent",
      "description": "Agent focused on code review.",
      "capabilities": [
        "code-review"
      ]
    }
  }
}
```

Conceptually:

```text
capabilities.json
    ↓
what can be done

agents.json
    ↓
who can do it

providers.json
    ↓
how inference is executed
```

Capabilities are small declarative objects.

RAPcl does **not** define capability inheritance, capability variants, or `extends` between capabilities.

If a specialized capability is materially different from an existing one, it should be defined as a separate capability.

Example:

```json
{
  "capabilities": {
    "code-review": {
      "name": "Code Review",
      "description": "Analyze source code for defects, risks, and improvement opportunities."
    },

    "code-review-astra-6": {
      "name": "Code Review — Astra 6",
      "description": "Code review optimized for the specific strengths and constraints of Astra 6."
    }
  }
}
```

A small amount of duplication is preferred over introducing another inheritance and resolution mechanism.


---

## Invocation syntax

RAPcl intentionally preserves the direct model-reference convention used by OpenCode and extends it with an explicit Agent namespace.

### Direct model invocation

```text
<provider>/<model>
<provider>/<model>#<variant>
```

Examples:

```text
openai/gpt-5.6
openai/gpt-5.6#high
openrouter/anthropic/claude-sonnet-4.5#high
```

### Agent invocation

Canonical form:

```text
agent:<agent-id>
agent:<agent-id>#<variant>
```

Examples:

```text
agent:sentinel
agent:sentinel#high
```

RAPcl also defines a short alias:

```text
a:<agent-id>
a:<agent-id>#<variant>
```

Examples:

```text
a:sentinel
a:sentinel#high
```

The `a:` form is shorthand only.

Implementations should normalize it to the canonical `agent:` form before resolution:

```text
a:sentinel#high
        ↓
agent:sentinel#high
```

Documentation, logs, serialized normalized references, and error messages should prefer the canonical `agent:` form.

---

## Relationship to OpenCode

RAPcl adopts the OpenCode-style direct model-reference convention:

```text
provider/model
provider/model#variant
```

and extends the invocation grammar with:

```text
agent:<agent-id>
agent:<agent-id>#<variant>
```

RAPcl should therefore be described as an **extension or syntax superset of OpenCode-style model references**, not as a claim of full OpenCode configuration or runtime compatibility.

Full compatibility should only be claimed if it is formally tested by conformance tests.

OpenCode model-reference documentation:

https://opencode.ai/v2/docs/models

---

## Agent discovery

RAPcl is intended to expose the Agents configured for a consuming project.

A project should not need to know every Agent in advance or inspect Provider configuration directly.

A conforming runtime should be able to expose:

- available Agent IDs;
- human-readable Agent names;
- Agent descriptions;
- declared capabilities;
- capability metadata relevant to the caller.

The configuration representation and the discovery/runtime representation are intentionally different.

### Configuration representation

Configuration should remain normalized and avoid unnecessary duplication:

```json
{
  "agents": {
    "review-agent": {
      "provider": "openai-reasoner",
      "name": "Review Agent",
      "description": "Agent focused on software review.",
      "capabilities": [
        "code-review"
      ]
    }
  }
}
```

### Discovery/runtime representation

A discovery response should return materialized information that is directly useful to the caller:

```json
{
  "id": "review-agent",
  "name": "Review Agent",
  "description": "Agent focused on software review.",
  "capabilities": [
    {
      "id": "code-review",
      "name": "Code Review",
      "description": "Analyze source code for defects, risks, and improvement opportunities."
    }
  ]
}
```

The consumer should not need to perform joins between Agent and Capability configuration files.

Conceptually:

```text
normalized configuration
        ↓
RAPcl resolution
        ↓
materialized public descriptor
```

Useful terminology:

```text
configuration objects:
- AgentDefinition
- CapabilityDefinition
- ProviderDefinition

resolved/runtime objects:
- AgentDescriptor
- CapabilityDescriptor
- EffectiveProvider
```

The public Agent descriptor should expose only information relevant to the consumer.

Internal execution details such as Provider credentials, backend URLs, or implementation-specific configuration do not need to appear in the Agent descriptor.

RAPcl may be exposed through different transports or adapters, including an MCP server, HTTP API, CLI, SDK, IPC mechanism, or another runtime interface.

Those transports are outside the core data model.

For example, an MCP adapter could expose operations conceptually equivalent to:

```text
list_agents
get_agent
invoke_agent
```

without making MCP itself a requirement of the RAPcl core specification.


---

## Agent variants

An Agent is a **persona**: its name, description, instructions, capabilities, tools, skills, and permissions.

An **engine** is what runs that persona: the harness (the Agent's `access`) plus the Provider, with an optional Provider Variant.

An **Agent Variant** runs the same persona on another engine:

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

        "big-model": {
          "providerVariant": "big"
        }
      }
    }
  }
}
```

```text
a:todd            → Todd on workstation-ollama through codex (the default engine)
a:todd#agy-neon   → Todd on google-antigravity-neon#high through agy
a:todd#big-model  → Todd on workstation-ollama#big through codex
```

An Agent Variant accepts exactly three fields, all optional:

| Field | Meaning | Default when absent |
| :--- | :--- | :--- |
| `provider` | Provider of the engine. | The Agent's `provider`. |
| `providerVariant` | Variant of the Provider the Agent Variant resolves to. | No Provider Variant is applied. |
| `access` | Access definition of the engine. | The Agent's `access`. |

### Agent Variant rules

An Agent Variant:

- belongs to exactly one Agent and has a kebab-case identifier;
- swaps only the engine: everything else is inherited from the Agent, and any other field is invalid;
- cannot nest another variant and cannot redefine the persona;
- wins over a Provider Variant of the same name;
- is never exposed by `listAgents` or `getAgent`.

`agent:X#Y` is resolved in this order:

```text
Y is an Agent Variant of X       → use that engine
otherwise                        → Y is a Variant of X's Provider (as before Agent Variants existed)
neither                          → explicit RAPCL_VARIANT_NOT_FOUND, listing X's Agent Variants
```

A direct model reference (`provider/model#variant`) never consults Agent Variants.

Give an Agent Variant a name that says what it swaps (`agy-neon`, `codex-ollama`, `claude-opus`), not a level (`high`).

### Limitations

- A session starts with one engine. Changing the variant means starting a new session.
- References have a single variant segment, so an Agent Variant's name stands for the whole combination, including its Provider Variant.

---

## Variant resolution

For:

```text
agent:sentinel#high
```

the resolver performs:

```text
resolve agent "sentinel"
        ↓
is "high" an Agent Variant of "sentinel"?
   yes → use its provider, providerVariant, and access
   no  → use agent.provider, and "high" as the Provider variant
        ↓
resolve Provider
        ↓
resolve Provider variant (if any)
        ↓
apply Variant overlay
        ↓
apply explicit runtime overrides
        ↓
validate
        ↓
EffectiveProvider
```

Conceptually:

```text
EffectiveProvider =
    Provider
    ⊕ Variant
    ⊕ RuntimeOverrides
```

A missing requested Variant must produce an explicit resolution error.

It must not be silently ignored.

An Agent Variant never adds a layer to this merge: it only selects which Provider and which Provider Variant are merged.

---

## Merge semantics

The initial specification should use deterministic merge behavior.

Recommended baseline:

- scalar values: the more specific value replaces the previous value;
- objects: recursively merged;
- arrays: replaced as a whole;
- absent properties: preserve the previous value;
- `null`: has no special delete meaning and is accepted only where permitted by the schema.

The precedence order is:

```text
Provider
   ↓
Variant
   ↓
Structured Runtime Overrides
   ↓
EffectiveProvider
```

The most specific valid layer wins.

---

## Model metadata

RAPcl should not maintain its own complete model catalog.

Instead, implementations may consume dynamic upstream model metadata from [models.dev](https://models.dev/).

Conceptually:

```text
models.dev
    ↓
catalog loader
    ↓
normalization
    ↓
local model overrides
    ↓
Effective Model Catalog
```

The upstream catalog is dynamic data and should not be coupled to the RAPcl software release cycle.

models.dev repository:

https://github.com/anomalyco/models.dev

models.dev describes itself as an open-source database of AI model specifications, pricing, and capabilities and exposes its data programmatically through its API.

### Local Catalog Snapshot Helper

An optional local snapshot of the upstream catalog can be fetched into `.cache/models.dev.json` (git-ignored) for offline inspection or per-provider partitioning. RAPCL consumers do not require Models.dev or internet access during runtime operation.

To refresh the snapshot deterministically from `https://models.dev/api.json`:

```bash
# Direct script execution (works from any working directory):
bash scripts/update-models-dev.sh

# Or via package manager:
pnpm run update:models-dev
```

To run the automated validation tests for the snapshot updater:

```bash
pnpm run test:models-dev
```

---

## Catalog modes

RAPcl should support at least two catalog strategies.

### Rolling

Use current upstream metadata and refresh it periodically.

Example:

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

Typical behavior:

```text
runtime starts
    ↓
local cache exists?
    ├── no  → fetch upstream catalog
    └── yes
          ↓
        cache expired?
          ├── no  → use cache
          └── yes → attempt refresh
                       ├── success → replace cache
                       └── failure → use previous valid cache
```

### Pinned

Use a specific upstream revision for deterministic environments.

Example:

```json
{
  "catalog": {
    "source": "models.dev",
    "mode": "pinned",
    "revision": "<upstream-revision>"
  }
}
```

Pinned mode is suitable for:

- CI;
- production deployments;
- reproducible tests;
- deterministic environments.

---

## Local model metadata

User-defined model metadata lives separately from the upstream catalog.

Example:

```text
models.local.json
```

```json
{
  "models": {
    "my-provider/custom-reasoner": {
      "reasoning": true
    }
  }
}
```

Users may:

- define models that do not exist upstream;
- modify metadata for an existing model;
- intentionally override upstream model metadata.

The upstream catalog must never overwrite the local user file.

### Precedence

```text
user-defined model metadata
    >
upstream model metadata
```

If a model identifier exists in both sources, the local definition wins.

Such a replacement is intentional and should not be treated as a validation error.

Implementations should emit a clear warning when local metadata replaces an upstream entry.

Example:

```text
WARNING:
User-defined model "openai/example-model" overrides metadata from models.dev.
Upstream metadata will be ignored for this model.
```

---

## Configuration files

The initial RAPcl configuration is intentionally divided by responsibility:

```text
providers.json
agents.json
capabilities.json
models.local.json
```

## Optional administrative helper

RAPCL includes a small, optional Go executable for administering the canonical
JSON files. It does not participate in runtime resolution, and consumers do not
depend on it. Creating and maintaining the same JSON files manually remains
fully supported.

Build release binaries from this directory:

```bash
./scripts/build.sh
```

The script writes `darwin/arm64` and `linux/amd64` executables to
`build/bin/<os>/rapcl`, then copies the Darwin binary to
`/usr/local/bin/rapcl` and ad-hoc signs it when running on macOS. Set
`RAPCL_BUILD_DIR` to select another build output root or `RAPCL_INSTALL_DIR`
to select another installation directory. For a development build targeting the current machine, use
`go build -o rapcl ./cmd/rapcl`.

The helper has four commands:

```bash
rapcl config    [--global | --dir PATH]
rapcl apply     [--global | --dir PATH] [--replace] FILE|-
rapcl doctor    [--global | --dir PATH]
rapcl harnesses [--global | --dir PATH] [--write]
```

- `config` interactively adds or edits Providers, Agents, Capabilities, local
  Model metadata, Variants (inside Provider JSON), and Harness access metadata
  (the Agent `access` field or Harnesses definitions). Existing definitions and
  extension fields are retained. The session is validated and written only when `save`
  is selected; `cancel` and invalid candidates do not modify persistent files.
- `apply` accepts JSON only. By default, maps and entity objects are reconciled
  recursively, while arrays and scalar values are replaced. Definitions absent
  from the apply document remain untouched, so repeated application is
  idempotent. `--replace` is the explicit destructive alternative.
- `doctor` parses the canonical files, checks their schema-shaped field rules,
  validates Provider, Agent, Capability, Variant, Agent Variant, Model, and
  Harness/access definitions, and verifies cross-file references (including
  the Provider and Provider Variant each Agent Variant names). It exits
  non-zero with concrete diagnostics for invalid configuration.
- `harnesses` discovers canonical AI execution harnesses available on the host
  (`agy`, `claude`, `codex`, `kiro`, `opencode`). With `--write`, it registers
  their definitions in `harnesses.json` and human-readable `harnesses.md` for
  consuming applications (e.g. ORC, Hive Worker) to discover.

The aggregate apply document uses the canonical map names. It is an import
representation only; the helper materializes the normal canonical files:

```json
{
  "providers": {
    "local": { "type": "openai-compatible", "model": "coder" }
  },
  "capabilities": {},
  "agents": {
    "coder": {
      "provider": "local",
      "name": "Coder",
      "description": "Software engineering agent."
    }
  }
}
```

For global administration, `--global` uses `RAPCL_HOME` when set and otherwise
`~/.rapcl/`. `--dir PATH` selects an explicit project/local configuration
directory. With neither option, an existing configuration in the current
directory is selected; otherwise the global directory is selected. A selected
directory is authoritative and is not merged implicitly with another scope.
Consumers may define their own project-to-global selection policy and continue
loading these directories directly.

Examples:

```bash
# Fresh or existing global configuration
rapcl config --global

# Project-local configuration in an application-defined directory
rapcl config --dir .project/rapcl

# Declarative partial update from a file or stdin
rapcl apply --global config.json
rapcl apply --global - < config.json

# Validate manually created canonical files
rapcl doctor --dir .project/rapcl

# The commands work through SSH without any SSH-specific RAPCL behavior
ssh -t machine 'rapcl config --global'
ssh machine 'rapcl apply --global -' < config.json
ssh machine 'rapcl doctor --global'
```

RAPCL remains file-based: no initialization marker, registry, cache, database,
or helper provenance is created. A valid manual configuration is equivalent to
one materialized by `apply`.

### `providers.json`

Defines inference execution configuration:

```text
providers
└── <provider-id>
    ├── type
    ├── model
    ├── provider/runtime options
    └── variants? 
        └── <variant-id>
            └── overlay
```

### `agents.json`

Defines Agents, their Provider references, and their optional Agent Variants.

```text
agents
└── <agent-id>
    ├── provider
    ├── name, description, capabilities, instructions, ...
    ├── access?
    └── variants?
        └── <variant-id>
            ├── provider?
            ├── providerVariant?
            └── access?
```


### `capabilities.json`

Defines reusable, globally named Agent capabilities.

Agents reference capability IDs rather than duplicating the same capability metadata.

Capabilities are complete definitions and do not support inheritance or variants.

### `models.local.json`

Defines user-owned model metadata additions and overrides.

Upstream catalog cache data is generated runtime state and is not intended to be manually edited.

---

## JSON as the normative format

JSON is the normative interchange format for RAPcl.

Reasons include:

- deterministic parsing;
- first-class JSON Schema support;
- broad language support;
- predictable tooling behavior;
- straightforward programmatic generation;
- portable validation.

Implementations may optionally accept convenience formats such as:

- JSONC;
- YAML;
- TOML.

Those formats are implementation conveniences only.

They must normalize to the same canonical configuration semantics defined by RAPcl.

---

## Identifiers

RAPcl recommends stable, kebab-case identifiers.

Examples:

```text
sentinel
memory-worker
coding-agent
openai-reasoner
local-coder
long-context
```

Identifiers are intended for use in:

- configuration references;
- CLIs;
- APIs;
- logs;
- telemetry.

Exact identifier grammar will be specified normatively by the schema/specification.

---

## Runtime independence

RAPcl does not assume a particular application architecture.

It is intended to work across:

- local applications;
- distributed systems;
- CLIs;
- servers;
- desktop applications;
- automation systems;
- agent runtimes;
- development tools;
- self-hosted infrastructure;
- cloud-hosted systems.

Different projects should be able to consume the same configuration and invocation semantics independently.

---

## Architectural boundary

RAPcl is an adapter and configuration layer between consuming applications and externally executed AI agents.

### Configuration versus execution

```text
RAPcl describes:
"What exists and how should I access it?"

External runtime owns:
"How is it actually running?"
```

RAPcl owns:

```text
agent identity & discovery
provider resolution
variant overlays
model metadata integration & local overrides
invocation reference grammar
override semantics
access adapter configuration
validation & conformance
```

Consuming projects and external runtimes own:

```text
business logic
agent cognitive loops & execution
harness implementation & runtime behavior
process supervision, PIDs, container lifecycles
job scheduling, worker pools, queues
tool implementations & permission systems
application UX
session & interaction lifecycle management
```

### Provider and Harness are orthogonal

Provider and Harness solve two fundamentally different problems:

- **Provider**: Answers *"Which inference/model configuration backs this Agent?"*
- **Harness / Access Adapter**: Answers *"Through which execution/access mechanism does the application interact with this Agent?"*

These two dimensions vary independently:
- The same Provider can back multiple Agents running across different Harnesses (e.g., OpenCode, ORC scripts, CLI daemons).
- The same Harness can operate Agents backed by different Providers.

RAPcl must not collapse Provider and Harness into the same abstraction.

### Architectural decision test

For every future feature proposal, ask:

> *Does this describe how an application discovers, resolves, configures, or accesses an Agent?*  
> If **yes**, it may belong in RAPcl.
>
> *Does this answer how an Agent or Harness actually executes, loops, schedules, restarts, or orchestrates work?*  
> If **yes**, it belongs strictly outside RAPcl.

---

## Resolution invariants

The initial specification enforces the following rules:

1. A Provider is complete and independently resolvable.
2. A Provider does not inherit from another Provider.
3. A Variant belongs to exactly one Provider namespace.
4. A Variant cannot reference another Variant.
5. A Variant contains only valid Provider/runtime overrides.
6. An Agent's `provider` must reference an existing Provider.
7. `agent:X#Y` resolves `Y` first among the Agent Variants of `X`, then inside the Provider selected by Agent `X`.
8. A missing requested Variant is an explicit resolution error.
9. Applying a Variant never mutates the stored Provider.
10. `EffectiveProvider` is an ephemeral result of resolution.
11. The shorthand `a:` normalizes to the canonical `agent:` namespace.
12. Local model metadata takes precedence over matching upstream metadata.
13. A Capability is a complete global definition and does not inherit from another Capability.
14. An Agent may reference one or more existing Capability IDs.
15. Discovery responses materialize Agent and Capability metadata for consumers without exposing unnecessary Provider internals.
16. Provider and Harness are orthogonal concepts and must not be combined into a single entity.
17. Agents and Harnesses execute outside RAPcl; RAPcl does not supervise processes or manage execution lifecycles.
18. Generic Agent discovery exposes public metadata and must not leak credentials, API keys, or private internal harness configurations.
19. An Agent Variant swaps only the engine (`provider`, `providerVariant`, `access`) and never the persona.
20. A Variant of a Provider never changes the harness or the Provider.
21. The engine is selected when a session starts; another variant means a new session.

---

## Example

### `providers.json`

```json
{
  "providers": {
    "openai-reasoner": {
      "type": "openai",
      "model": "gpt-5.6",
      "apiKey": "${OPENAI_API_KEY}",
      "timeout": 300,

      "variants": {
        "high": {
          "effort": "high"
        },

        "fast": {
          "effort": "low",
          "timeout": 120
        }
      }
    },

    "local-coder": {
      "type": "openai-compatible",
      "baseUrl": "http://localhost:11434/v1",
      "model": "some-coding-model",
      "timeout": 900
    }
  }
}
```

### `agents.json`

```json
{
  "agents": {
    "sentinel": {
      "provider": "openai-reasoner",
      "name": "Sentinel",
      "description": "General-purpose reasoning and analysis agent.",
      "capabilities": [
        "code-review"
      ]
    },

    "coding-agent": {
      "provider": "local-coder",
      "name": "Coding Agent",
      "description": "Software engineering agent.",
      "capabilities": [
        "code-generation",
        "code-review",
        "repository-editing"
      ]
    }
  }
}
```

### `capabilities.json`

```json
{
  "capabilities": {
    "code-generation": {
      "name": "Code Generation",
      "description": "Generate source code from requirements."
    },

    "code-review": {
      "name": "Code Review",
      "description": "Analyze source code for defects, risks, and improvement opportunities."
    },

    "repository-editing": {
      "name": "Repository Editing",
      "description": "Modify files inside a source repository."
    }
  }
}
```

### Invocation

```text
agent:sentinel
agent:sentinel#high
a:sentinel#fast
```

Resolution of:

```text
a:sentinel#high
```

becomes:

```text
a:sentinel#high
        ↓ normalize
agent:sentinel#high
        ↓
agents["sentinel"]
        ↓
provider = "openai-reasoner"
        ↓
providers["openai-reasoner"]
        ↓
variants["high"]
        ↓
Provider + Variant
        ↓
EffectiveProvider
```

---

## Conformance

RAPcl is testable independently of implementation language.

Given the same:

- RAPcl configuration;
- model catalog;
- local model metadata;
- invocation reference;
- runtime overrides;

conforming implementations must resolve to equivalent effective configuration or produce the equivalent standardized error code.

The test fixtures are located in [`conformance/`](conformance/):

- [`conformance/valid/`](conformance/valid/): Test cases asserting correct resolution, discovery, normalization, and local overrides.
- [`conformance/invalid/`](conformance/invalid/): Test cases asserting standard failure codes (`RAPCL_AGENT_NOT_FOUND`, `RAPCL_VARIANT_NOT_FOUND`, `RAPCL_INVALID_REFERENCE`, etc.).
- [`conformance/expected/`](conformance/expected/): Expected resolved objects and error codes.

Run conformance tests using:

```bash
pnpm run test:conformance
```

---

## Repository structure

```text
rapcl/
├── README.md
├── LICENSE
├── THIRD_PARTY_NOTICES.md
├── CHANGELOG.md
├── CONTRIBUTING.md
│
├── docs/                               # Normative technical specifications
│   ├── core-architecture.md
│   ├── invocation-grammar.md
│   ├── resolution-and-merge.md
│   ├── agent-discovery-api.md
│   ├── access-adapter-contract.md
│   ├── model-catalog-service.md
│   └── terminology.md
│
├── cmd/rapcl/                          # Go administrative CLI (config, apply, doctor, harnesses)
├── internal/config/                    # Go configuration validation & harness discovery
│
├── schema/                             # JSON Schemas (Draft 2020-12)
│   ├── providers.schema.json
│   ├── agents.schema.json
│   ├── capabilities.schema.json
│   ├── harnesses.schema.json
│   └── models-local.schema.json
│
├── examples/                           # Canonical example configurations
│   ├── providers.json
│   ├── agents.json
│   ├── capabilities.json
│   ├── harnesses.json
│   └── models.local.json
│
├── conformance/                        # Cross-language conformance test suite
│   ├── valid/                          # Valid input fixtures
│   ├── invalid/                        # Invalid input fixtures
│   └── expected/                       # Expected output & error fixtures
│
└── packages/
    └── typescript/                     # Reference implementation (@rapcl/core)
```

The specification and schemas are authoritative. SDKs, adapters, CLIs, and other implementations must conform to them rather than define competing semantics.

---

## Reference implementation (`@rapcl/core`)

The repository includes the canonical reference implementation written in TypeScript (`packages/typescript`), published as `@rapcl/core`.

### Installation

```bash
npm install @rapcl/core
```

### Usage example

```typescript
import {
  loadConfig,
  resolveInvocation,
  listAgents,
} from "@rapcl/core";

// Load configuration from directory containing providers.json, agents.json, etc.
const config = await loadConfig("./examples");

// Agent discovery (capabilities materialized, secrets redacted)
const agents = listAgents(config);
console.log("Discovered agents:", agents);

// Deterministic resolution with variant overlay and runtime overrides
const effectiveProvider = resolveInvocation(
  config,
  "agent:sentinel#high",
  { timeout: 600 }
);
console.log("Effective Provider:", effectiveProvider);
```

---

## Development and verification

To run all validations, schema checks, type checks, unit tests, and conformance tests:

```bash
# Install dependencies
pnpm install

# Run full verification suite
pnpm run verify
```

### Available pnpm scripts

- `pnpm run verify` (or `pnpm verify`) — executes full verification: typecheck, schema validation, example validation, unit tests, conformance tests, build, lint, and format check.
- `pnpm test` — runs unit tests covering parser, resolver, discovery, merge, catalog, and secret protection.
- `pnpm run test:conformance` — runs all conformance suite test cases (`conformance/`).
- `pnpm run validate:schema` — validates JSON schemas against Draft 2020-12 using Ajv.
- `pnpm run validate:examples` — validates example configurations against schemas and semantic constraints.
- `pnpm run build` — compiles `@rapcl/core` via `tsc`.
- `pnpm run lint` — runs architectural and anti-overengineering lint rules.
- `pnpm run format:check` — checks JSON and file formatting.

---

## Initial scope

The initial RAPcl specification is expected to cover:

- JSON configuration;
- JSON Schema;
- named Providers;
- Provider-local Variants;
- Agent definitions;
- Agent Variants (engine swap);
- global Capability definitions;
- Agent capability references;
- Agent discovery descriptors;
- direct model references;
- `#variant` syntax;
- canonical `agent:` references;
- shorthand `a:` references;
- runtime Agent variant application;
- structured runtime overrides;
- deterministic resolution;
- models.dev catalog integration;
- rolling and pinned catalog modes;
- local model metadata;
- deterministic local-over-upstream precedence;
- warnings for upstream metadata overrides;
- examples;
- conformance tests.

RAPcl deliberately avoids introducing additional abstractions unless a concrete requirement requires them.

---

## Design principles

### Small abstraction surface

Prefer:

```text
Agent → Provider → Model
```

over deeper configuration hierarchies.


### Prefer duplication over unnecessary indirection

RAPcl does not treat deduplication as a goal by itself.

Reusable abstractions should be introduced only when they materially reduce configuration size, repetition, or operational complexity.

A useful rule of thumb is:

```text
large configuration object
+ common small deltas
+ repeated reuse
→ variant

small declarative object
+ occasional specialization
→ duplicate definition
```

This is why Provider Variants exist: Provider definitions can become large, and variants commonly change only a small subset of that configuration.

Capabilities are intentionally different. They are small definitions, so specialized capabilities should normally be copied into a new complete definition rather than connected through inheritance.

Examples:

```text
Provider variants       ✓
Agent variants          ✓  (engine swap only, single level)
Capability inheritance  ✗
Agent inheritance       ✗
Variant inheritance     ✗
```

In short:

```text
Prefer structural simplicity
over maximum deduplication.
```

### Structural simplicity

If an invalid state can be made impossible to express, prefer that over adding runtime validation for it.

Providers do not inherit from Providers, and Variants do not inherit from Variants.

### Reuse existing conventions

Where an existing ecosystem convention already works, RAPcl should reuse it rather than inventing a competing syntax.

### Explicit extension

RAPcl-specific syntax should be obvious.

The `agent:` namespace clearly distinguishes Agent invocation from direct model invocation.

### Dynamic model knowledge

Model metadata changes faster than runtime software.

Catalog updates should not require a RAPcl release.

### Deterministic user control

Upstream metadata provides defaults.

Explicit local model metadata takes precedence.

### Local/cloud neutrality

The configuration model should not care where inference executes.

### Portability

The same configuration concepts should be reusable by unrelated applications and projects.

---

## Non-goals

RAPcl does not attempt to standardize or manage:

- agent execution lifecycle (starting, stopping, restarting, or supervising processes);
- harness implementation and runtime infrastructure (containers, worker pools, queues, process supervisors, autoscaling);
- agent reasoning architecture or cognitive loops;
- session, conversation, or context storage and lifecycle management;
- tool implementation or sandboxing systems;
- tool permission systems;
- orchestration workflows or multi-agent coordination;
- prompts or instruction formats;
- application UX;
- mandatory automatic Agent selection by capability;
- a mandatory discovery transport such as MCP or HTTP;
- vendor APIs themselves.

Those remain responsibilities of external runtimes, harnesses, and consuming applications.

---

## Open design questions

Two key areas remain active open design questions for subsequent specification revisions:

1. **Harness / Adapter Schema**: The exact schema properties and naming (`adapter`, `harness`, or `runtime`) within `agents.json` specifying access parameters (e.g., command, endpoint, socket, protocol) needed by application-side adapters.
2. **Interaction and Context Model**: Declarative descriptions of an Agent's interaction contract (e.g., stateless single-shot, session/conversational, external workflow such as ORC). RAPcl will describe what the application needs to know to communicate, without managing or supervising session lifecycles.

---

## Versioning

RAPcl is expected to use explicit specification versions.

During early development:

```text
0.x
```

may introduce breaking changes.

A future `1.0` release should represent a stable configuration and resolution contract suitable for independent implementations.

Configuration files are expected to expose their RAPcl/schema version so implementations can validate them deterministically.

---

## References and acknowledgements

### OpenCode

RAPcl's direct model-reference syntax is intentionally based on the `provider/model[#variant]` convention documented by OpenCode.

RAPcl extends that convention with explicit Agent references.

Documentation:

https://opencode.ai/v2/docs/models

RAPcl is an independent project and does not claim full OpenCode compatibility unless separately demonstrated through conformance testing.

### models.dev

RAPcl implementations may consume model metadata from models.dev rather than maintaining a separate canonical model database.

Project:

https://models.dev/

Repository:

https://github.com/anomalyco/models.dev

models.dev is an independent upstream project. RAPcl does not own or redefine its catalog.

---

## Contributing & License

See [CONTRIBUTING.md](CONTRIBUTING.md) for how issues and external pull requests are reviewed and integrated.

Released under the [MIT License](LICENSE). Third-party attributions are maintained in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [`licenses/`](licenses/).
