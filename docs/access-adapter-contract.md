# Technical Specification: Agent Access Adapter Contract (`PRD-ACCESS-ADAPTER`)

## Why

Consuming applications operate across diverse deployment environments and must connect to AI agents executing in varied runtimes—including local CLI tools (e.g., ORC, OpenCode), long-running HTTP daemons, local IPC Unix domain sockets, or remote custom execution harnesses.

While RAPcl specifies inference providers (which model/API backs the agent) and declared capabilities (what tasks the agent performs), applications also require a standardized, declarative mechanism to know **how to establish communication** with an external agent or harness.

Without an authoritative access configuration standard:
- Consuming applications hardcode custom invocation logic for every agent.
- Runtime connection parameters become tangled with inference provider parameters.
- Secrets or internal infrastructure topologies leak into public discovery surfaces.

RAPcl standardizes access configuration via the **Agent Access Adapter Contract**, while strictly maintaining the architectural boundary: RAPcl provides access parameters; it does not execute, schedule, or supervise agent processes.

### Goals

1. **Standardized Access Declaration**: Enable agent definitions in `agents.json` to declare structured connection parameters for application-side adapters.
2. **Pluggable Transport Support**: Support common communication transports:
   - `command` for local CLI execution.
   - `http` for network services and HTTP daemons.
   - `socket` for local IPC via Unix domain sockets.
   - `custom` for proprietary or domain-specific integration harnesses.
3. **Harness Neutrality**: Maintain an open transport model without hardcoding closed harness enumerations or vendor-specific execution frameworks.
4. **Strict Discovery Isolation**: Ensure access adapter configurations (which may contain internal network addresses or privileged paths) are completely excluded from public agent discovery (`listAgents`, `getAgent`).
5. **Orthogonal Architecture**: Ensure access adapter configuration and inference provider configuration remain fully orthogonal and independent.
6. **Zero Process Execution**: Retain RAPcl's lightweight footprint by prohibiting process supervision, background daemon management, PID tracking, or cognitive loops.

## What

### Functional Requirements

#### Transport Types
- **REQ-ACC-1 (Command Transport)**: Agent definitions MUST be able to configure command access consisting of a executable command string and optional string arguments array.
- **REQ-ACC-2 (HTTP Transport)**: Agent definitions MUST be able to configure HTTP access consisting of a valid endpoint URI.
- **REQ-ACC-3 (Socket Transport)**: Agent definitions MUST be able to configure socket access consisting of a Unix domain socket path.
- **REQ-ACC-4 (Custom Transport)**: Agent definitions MUST be able to configure custom access consisting of an adapter identifier string and optional arbitrary configuration dictionary.

#### Access Resolution API
- **REQ-ACC-5 (Explicit Access Resolution)**: RAPcl MUST provide a dedicated, trusted function `getAgentAccess(config, agentId)` to resolve an agent's access adapter configuration.
- **REQ-ACC-6 (Non-Configured Handling)**: If `getAgentAccess` is invoked for an agent lacking an `access` definition, it MUST fail with an explicit `AGENT_ACCESS_NOT_CONFIGURED` error.
- **REQ-ACC-7 (Invalid Access Validation)**: If `getAgentAccess` is invoked for an agent with malformed access configuration, it MUST fail with an explicit `INVALID_ACCESS_CONFIG` error.

#### Discovery Isolation
- **REQ-ACC-8 (Exclusion from Public Descriptors)**: The materialized `AgentDescriptor` returned by public discovery functions (`listAgents` and `getAgent`) MUST NOT include `access` definitions.
- **REQ-ACC-9 (Trusted Boundary)**: Access configuration MUST only be accessible through explicit, direct calls to `getAgentAccess`.

#### Provider and Access Orthogonality
- **REQ-ACC-10 (Independent Variation)**: Inference provider resolution (`resolveProvider`, `resolveAgent`, `resolveInvocation`) MUST function identically whether an agent defines an access adapter or not.
- **REQ-ACC-11 (Cross-Combination)**: Agents sharing the same provider MAY declare different access transports. Agents sharing the same access transport MAY be backed by different inference providers.

### Non-Functional Requirements

#### Boundary Invariants
- **REQ-NF-ACC-1 (No Process Spawning)**: RAPcl MUST NOT invoke `child_process.spawn`, `exec`, or create OS processes.
- **REQ-NF-ACC-2 (No Socket Connections)**: RAPcl MUST NOT open TCP/HTTP connections or connect to Unix sockets to verify liveness.
- **REQ-NF-ACC-3 (No Lifecycle Properties)**: Agent access configurations MUST NOT contain runtime lifecycle properties such as `restart`, `pid`, `container`, `schedule`, or `supervision`.
- **REQ-NF-ACC-4 (No Execution Loop Management)**: Cognitive loops, tool dispatch, and prompt engineering remain the sole responsibility of the external harness or consuming application.

### Success Criteria

1. Client applications can configure and retrieve connection parameters for CLI, HTTP, socket, and custom agent harnesses.
2. Public agent discovery surfaces remain sanitized and free of internal connection details.
3. Provider resolution and access configuration operate as independent, non-conflicting concerns.
4. Core RAPcl maintains 100% test coverage and passes all architectural anti-overengineering lint checks.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Software Engineers, Harness Developers, AI Execution Agents

This specification defines the schema, TypeScript types, discovery isolation rules, validation mechanics, and programmatic APIs for the Agent Access Adapter Contract in RAPcl.

---

### 2. Type System and Schema

#### 2.1 TypeScript Interfaces

```typescript
export interface CommandAccessDefinition {
  readonly type: "command";
  readonly command: string;
  readonly args?: readonly string[];
}

export interface HttpAccessDefinition {
  readonly type: "http";
  readonly endpoint: string;
}

export interface SocketAccessDefinition {
  readonly type: "socket";
  readonly path: string;
}

export interface CustomAccessDefinition {
  readonly type: "custom";
  readonly adapter: string;
  readonly config?: Readonly<Record<string, unknown>>;
}

export type AgentAccessDefinition =
  | CommandAccessDefinition
  | HttpAccessDefinition
  | SocketAccessDefinition
  | CustomAccessDefinition;
```

#### 2.2 JSON Schema Definition

In `schema/agents.schema.json`, the access definition (`$defs/access`) is specified under JSON Schema Draft 2020-12 using `oneOf`. It is referenced by the `access` property of `agentDefinition` and by the `access` property of each Agent variant (`agentVariant`), so both follow the same contract:

```json
{
  "access": {
    "type": "object",
    "required": ["type"],
    "oneOf": [
      {
        "type": "object",
        "properties": {
          "type": { "const": "command" },
          "command": { "type": "string", "minLength": 1 },
          "args": { "type": "array", "items": { "type": "string" } }
        },
        "required": ["type", "command"],
        "additionalProperties": false
      },
      {
        "type": "object",
        "properties": {
          "type": { "const": "http" },
          "endpoint": { "type": "string", "minLength": 1 }
        },
        "required": ["type", "endpoint"],
        "additionalProperties": false
      },
      {
        "type": "object",
        "properties": {
          "type": { "const": "socket" },
          "path": { "type": "string", "minLength": 1 }
        },
        "required": ["type", "path"],
        "additionalProperties": false
      },
      {
        "type": "object",
        "properties": {
          "type": { "const": "custom" },
          "adapter": { "type": "string", "minLength": 1 },
          "config": { "type": "object" }
        },
        "required": ["type", "adapter"],
        "additionalProperties": false
      }
    ]
  }
}
```

---

### 3. Resolution API Contract

#### 3.1 `getAgentAccess(config, agentId, variantId?)`

The function resolves the access adapter definition for the requested agent. With a `variantId`, it resolves the access of the engine that `agent:<agentId>#<variantId>` selects (see [`resolution-and-merge.md` §2.1](resolution-and-merge.md#21-engine-selection-precedes-the-merge)):

```typescript
export function getAgentAccess(
  config: RAPclConfig,
  agentId: string,
  variantId?: string
): AgentAccessDefinition;
```

##### Execution Logic:
1. Verify `config.agents[agentId]` exists. If absent, throw `UnknownAgentError(agentId)`. If the Agent's `variants` declaration is invalid, throw `ConfigValidationError`.
2. Select the access:
   - Without `variantId`: `agentDef.access`.
   - `variantId` is an Agent variant: that variant's `access`, else `agentDef.access`.
   - Otherwise `variantId` names a variant of the Agent's Provider. Provider variants never change the access, so the result is `agentDef.access`, after verifying that the Provider and the variant exist (`UnknownProviderError`, `UnknownVariantError`).

   If the selected access is absent, throw `AgentAccessNotConfiguredError(agentId)`.
3. Validate access configuration structure:
   - Ensure access is a non-null object and not an array.
   - Prohibit runtime lifecycle properties (`restart`, `pid`, `container`, `supervision`, `loop`, `schedule`, `autoRestart`, `status`).
   - Validate that `type` is one of `"command"`, `"http"`, `"socket"`, `"custom"`.
   - Validate transport-specific required fields (`command`, `endpoint`, `path`, or `adapter`).
   - If invalid, throw `InvalidAccessConfigError(agentId, details)`.
4. Return the typed `AgentAccessDefinition`.

#### 3.2 Discovery Isolation Invariant

Public discovery functions (`listAgents(config)` and `getAgent(config, agentId)`) return materialized `AgentDescriptor` objects containing strictly:
- `id`: string
- `name`: string
- `description`: string
- `capabilities`: CapabilityDescriptor[]

The `access` configuration is strictly private and MUST NOT be attached to `AgentDescriptor`. Agent `variants` describe engines (Provider and access), so they are private as well and MUST NOT be attached to `AgentDescriptor`.

---

### 4. Error Catalog

| Error Code | Error Class | Trigger Condition |
| :--- | :--- | :--- |
| `UNKNOWN_AGENT` | `UnknownAgentError` | Requested agent ID does not exist in configuration. |
| `AGENT_ACCESS_NOT_CONFIGURED` | `AgentAccessNotConfiguredError` | Requested agent exists but has no `access` block configured. |
| `INVALID_ACCESS_CONFIG` | `InvalidAccessConfigError` | Agent access block, or the access block of the selected Agent variant, is malformed, has unknown type, or contains prohibited lifecycle fields. |
| `UNKNOWN_VARIANT` | `UnknownVariantError` | Requested `variantId` is neither an Agent variant nor a variant of the Provider the engine resolves to. |
| `UNKNOWN_PROVIDER` | `UnknownProviderError` | A `variantId` was requested and the Provider of the selected engine does not exist. |
| `CONFIG_VALIDATION_ERROR` | `ConfigValidationError` | The Agent's `variants` declaration is invalid. |

---

### 5. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Agent Access Adapter Resolution and Isolation

  Scenario: Resolving command access definition
    Given a configured agent "cli-agent" with command access:
      | type    | command | args           |
      | command | orc     | ["--batch"]    |
    When "getAgentAccess(config, 'cli-agent')" is called
    Then the returned definition has type "command"
    And the command is "orc"
    And the args match ["--batch"]

  Scenario: Resolving HTTP access definition
    Given a configured agent "http-agent" with HTTP access:
      | type | endpoint                       |
      | http | http://127.0.0.1:9000/v1/agent |
    When "getAgentAccess(config, 'http-agent')" is called
    Then the returned definition has type "http"
    And the endpoint is "http://127.0.0.1:9000/v1/agent"

  Scenario: Resolving socket access definition
    Given a configured agent "socket-agent" with socket access:
      | type   | path                |
      | socket | /var/run/agent.sock |
    When "getAgentAccess(config, 'socket-agent')" is called
    Then the returned definition has type "socket"
    And the path is "/var/run/agent.sock"

  Scenario: Resolving custom access definition
    Given a configured agent "custom-agent" with custom access:
      | type   | adapter      | config               |
      | custom | grpc-harness | {"tls": true}        |
    When "getAgentAccess(config, 'custom-agent')" is called
    Then the returned definition has type "custom"
    And the adapter is "grpc-harness"

  Scenario: Public discovery isolates access configuration
    Given a configured agent "secure-agent" with command access "orc"
    When "getAgent(config, 'secure-agent')" is called
    Then the returned AgentDescriptor does not contain the "access" property

  Scenario: Provider resolution is orthogonal to access configuration
    Given an agent "hybrid-agent" backed by provider "anthropic-cloud"
    And "hybrid-agent" defines HTTP access to "http://127.0.0.1:8080"
    When invocation "agent:hybrid-agent" is resolved
    Then the resolved provider is "anthropic-cloud"
    And the resolved agent descriptor contains no "access" property

  Scenario: Agent variant overrides the access of the Agent
    Given a configured agent "todd" with command access "codex"
    And agent "todd" defines variant "agy-neon" with command access "agy"
    When "getAgentAccess(config, 'todd', 'agy-neon')" is called
    Then the returned definition has type "command"
    And the command is "agy"

  Scenario: Provider variant keeps the access of the Agent
    Given a configured agent "todd" with command access "codex" backed by provider "local-ollama"
    And provider "local-ollama" defines variant "high"
    When "getAgentAccess(config, 'todd', 'high')" is called
    Then the command is "codex"

  Scenario: Public discovery isolates Agent variants
    Given a configured agent "todd" defining variant "agy-neon"
    When "getAgent(config, 'todd')" is called
    Then the returned AgentDescriptor does not contain the "variants" property

  Scenario: Requesting access for agent without access block fails
    Given a configured agent "plain-agent" without an access block
    When "getAgentAccess(config, 'plain-agent')" is called
    Then the call fails with error code "AGENT_ACCESS_NOT_CONFIGURED"

  Scenario: Invalid access configuration fails validation
    Given a configured agent "broken-agent" with access type "invalid-transport"
    When "getAgentAccess(config, 'broken-agent')" is called
    Then the call fails with error code "INVALID_ACCESS_CONFIG"

  Scenario: Runtime lifecycle properties in access block are prohibited
    Given a configured agent "bad-agent" with access containing "restart: always"
    When "getAgentAccess(config, 'bad-agent')" is called
    Then the call fails with error code "INVALID_ACCESS_CONFIG"
```
