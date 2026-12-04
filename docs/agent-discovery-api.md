# Technical Specification: Agent Discovery and Capability Materialization (`PRD-DISCOVERY-API`)

## Why

In multi-agent architectures and AI-assisted workflows, consuming applications must be able to discover available agents, inspect their declared functional abilities, and reference them in a standard, predictable manner.

Without a standardized contract, every tool and application invents incompatible mechanisms to register agents, inspect capabilities, and format invocation strings. Furthermore, discovery endpoints frequently leak sensitive infrastructure credentials (such as API keys or internal endpoints) to clients that only need functional metadata.

RAPcl standardizes the discovery contract and invocation reference grammar, presenting consumers with clear, human-readable agent identities and fully materialized capabilities while preserving credential safety.

### Goals

1. **Capability Transparency**: Allow consuming applications to dynamically discover agent capabilities without needing pre-existing knowledge of the agent configuration files.
2. **Secret Isolation**: Guarantee that public agent discovery never exposes private provider credentials, tokens, or backend infrastructure topology.

## What

### Functional Requirements

#### Agent Discovery
- **REQ-DISC-1 (Agent Listing)**: The system MUST provide an API (`listAgents`) that enumerates all defined agents in a configured workspace.
- **REQ-DISC-2 (Agent Retrieval)**: The system MUST provide an API (`getAgent`) that retrieves a single agent by its unique identifier.
- **REQ-DISC-3 (Materialized Capabilities)**: Discovery responses MUST return `AgentDescriptor` objects with fully materialized capability metadata (including capability ID, display name, and functional description) so callers do not perform configuration joins.
- **REQ-DISC-4 (Capability Catalog Listing)**: The system MUST provide APIs (`listCapabilities`, `getCapability`) to inspect the global capability catalog independently of specific agents.

#### Security & Secret Redaction
- **REQ-SEC-1 (Credential Redaction)**: Agent discovery responses (`AgentDescriptor`, `CapabilityDescriptor`) MUST NOT expose authentication tokens, API keys (`apiKey`), HTTP authorization headers, or internal connection strings.
- **REQ-SEC-2 (Diagnostic Safety)**: When reporting resolution diagnostics or logging, sensitive fields MUST be redacted.

### Non-Functional Requirements

- **REQ-NF-1 (Determinism)**: Given identical workspace configurations and invocation strings, reference parsing and capability materialization MUST yield identical results.
- **REQ-NF-2 (Zero Runtime Mutation)**: Discovery queries MUST be read-only operations that do not modify workspace configuration or cached runtime state.
- **REQ-NF-3 (Language Agnostic)**: Discovery data structures MUST be expressible in standard JSON matching published JSON Schemas.

### Success Criteria

1. Applications can query available agents and receive rich capability descriptors without access to private provider credentials.
2. Conformance fixtures covering agent discovery, shorthand normalization, and capability materialization pass deterministically.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Software Engineers, Adapter Developers, AI Execution Agents

This specification defines the discovery interfaces, capability materialization contracts, and secret protection algorithms for client-facing agent discovery.

---

### 2. Discovery Data Structures

#### 2.1 CapabilityDescriptor
```typescript
export interface CapabilityDescriptor {
  id: string;
  name: string;
  description: string;
}
```

#### 2.2 AgentDescriptor
```typescript
export interface AgentDescriptor {
  id: string;
  name: string;
  description: string;
  capabilities: CapabilityDescriptor[];
}
```

---

### 3. Capability Materialization Algorithm

In static configuration (`agents.json`), agents reference capability IDs as string arrays:
```json
{
  "capabilities": ["code-review", "repository-editing"]
}
```

When an application calls `listAgents()` or `getAgent(id)`, the discovery service executes:

```text
materializeAgent(agentId, agentDef, capabilitiesMap):
  materializedCaps = []
  For each capId in (agentDef.capabilities || []):
    capDef = capabilitiesMap[capId]
    If not capDef:
      throw RAPclError("RAPCL_CAPABILITY_NOT_FOUND", "Agent '" + agentId + "' references unknown capability '" + capId + "'")
    materializedCaps.push({
      id: capId,
      name: capDef.name,
      description: capDef.description
    })
  return {
    id: agentId,
    name: agentDef.name,
    description: agentDef.description,
    capabilities: materializedCaps
  }
```

Consumers receive complete, self-describing descriptors without needing to join configuration files.

---

### 4. Secret Isolation & Redaction

#### 4.1 Invariant
Neither `AgentDescriptor` nor `CapabilityDescriptor` shall contain credentials, API tokens, HTTP authorization headers, internal provider URLs, or private access strings.

#### 4.2 Sensitive Key Filtering
When exporting configurations or logging diagnostics, any object key matching:
```regex
/(api[_-]?key|secret|token|password|auth|credential)/i
```
MUST have its string value redacted to `"[REDACTED]"`.

---

### 5. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Agent Discovery and Secret Redaction

  Scenario: listAgents returns all agents with materialized capabilities
    Given a configured workspace with capabilities "code-generation" and "code-review"
    And an agent "coding-agent" referencing both capabilities
    When the consuming application calls "listAgents()"
    Then the response contains an entry for "coding-agent"
    And the entry contains 2 materialized capability descriptors
    And each capability descriptor has "id", "name", and "description" populated

  Scenario: Missing capability in agent definition produces validation error
    Given an agent "broken-agent" referencing non-existent capability "telepathy"
    When "getAgent('broken-agent')" is called
    Then the call MUST fail with error code "RAPCL_CAPABILITY_NOT_FOUND"

  Scenario: Discovery descriptors never leak provider credentials
    Given an agent "secure-agent" backed by provider "openai-reasoner"
    And "openai-reasoner" defines `apiKey: "sk-test-secret"` and `baseUrl: "https://internal.example.test"`
    When "getAgent('secure-agent')" is called
    Then the returned descriptor has keys `["id", "name", "description", "capabilities"]`
    And "apiKey" and "baseUrl" are completely absent from the descriptor
```
