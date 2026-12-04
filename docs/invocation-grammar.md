# Technical Specification: Invocation Grammar and Normalization (`PRD-INVOCATION-GRAMMAR`)

## Why

In multi-agent architectures and AI-assisted workflows, consuming applications must be able to discover available agents, inspect their declared functional abilities, and reference them in a standard, predictable manner.

Without a standardized contract, every tool and application invents incompatible mechanisms to register agents, inspect capabilities, and format invocation strings. Furthermore, discovery endpoints frequently leak sensitive infrastructure credentials (such as API keys or internal endpoints) to clients that only need functional metadata.

RAPcl standardizes the discovery contract and invocation reference grammar, presenting consumers with clear, human-readable agent identities and fully materialized capabilities while preserving credential safety.

### Goals

1. **Normalized Identification**: Provide intuitive, standardized invocation reference strings for agents and models.
2. **Convenience & Canonical Normalization**: Support concise shorthand syntax for human interactive environments while enforcing deterministic normalization to canonical forms.

## What

### Functional Requirements

#### Invocation Syntax
- **REQ-INV-1 (Direct Model References)**: The system MUST support OpenCode-style direct model references in the format `<provider>/<model>` and `<provider>/<model>#<variant>`.
- **REQ-INV-2 (Canonical Agent References)**: The system MUST support canonical agent references in the format `agent:<agent-id>` and `agent:<agent-id>#<variant>`.
- **REQ-INV-3 (Shorthand Normalization)**: The system MUST recognize the shorthand alias `a:<agent-id>[#<variant>]` and normalize it to the canonical `agent:<agent-id>[#<variant>]` format prior to resolution or logging.
- **REQ-INV-4 (Variant Syntax)**: The system MUST treat `#<variant>` as a runtime overlay specifier strictly scoped to the underlying provider.

### Non-Functional Requirements

- **REQ-NF-1 (Determinism)**: Given identical workspace configurations and invocation strings, reference parsing and capability materialization MUST yield identical results.

### Success Criteria

1. Shorthand invocation strings (`a:sentinel#fast`) reliably resolve to canonical representations across all supported tools.
2. Conformance fixtures covering agent discovery, shorthand normalization, and capability materialization pass deterministically.

## How

### 1. Overview and Authority

- **Status**: Approved / Canonical
- **Audience**: Software Engineers, Parser Implementers, AI Execution Agents

This specification defines the formal grammar, lexical constraints, parsing rules, and normalization algorithms for RAPcl invocation references.

---

### 2. Formal Grammar (EBNF)

```ebnf
InvocationReference ::= AgentReference | DirectModelReference

AgentReference      ::= AgentNamespace ":" AgentId ("#" VariantId)?
AgentNamespace      ::= "agent" | "a"
AgentId             ::= KebabIdentifier

DirectModelReference::= ProviderPart "/" ModelPart ("#" VariantId)?
ProviderPart        ::= KebabIdentifier
ModelPart           ::= [a-zA-Z0-9_.:-]+
VariantId           ::= KebabIdentifier

KebabIdentifier     ::= [a-z0-9]+ ("-" [a-z0-9]+)*
```

#### 2.1 Grammar Invariants
1. `AgentReference` MUST start with prefix `agent:` (canonical) or `a:` (shorthand).
2. `DirectModelReference` MUST contain at least one forward slash (`/`) and MUST NOT begin with `agent:` or `a:`.
3. Model identifiers (`ModelPart`) may contain periods, colons, underscores, or hyphens to accommodate upstream vendor model tags (e.g. `claude-sonnet-4.5`, `qwen3-coder:30b`, `gpt-5.6`).
4. Variant references (`#VariantId`) are strictly single-level kebab-case identifiers.

#### 2.2 Meaning of the Variant Segment
The grammar has one variant segment and does not distinguish kinds of variant. Its meaning depends on the reference and is decided at resolution ([`resolution-and-merge.md` §2.1](resolution-and-merge.md#21-engine-selection-precedes-the-merge)):

1. In an `AgentReference`, `VariantId` names an Agent variant of that Agent when the Agent declares one with that ID. Otherwise it names a variant of the Agent's Provider.
2. In a `DirectModelReference`, `VariantId` always names a variant of the Provider. Agent variants are never consulted.
3. There is no second segment for combining an Agent variant with a Provider variant (`agent:todd#agy-neon#high` is malformed). An Agent variant carries its own `providerVariant`.
4. Parsing and normalization are identical for both kinds of variant. A parser MUST NOT read configuration to classify the segment.

---

### 3. Normalization Algorithm

Before resolution, logging, or persistence, implementations MUST normalize references:

```text
normalizeInvocation(rawReference):
  1. If rawReference matches /^a:([a-z0-9-]+)(#([a-z0-9-]+))?$/:
       return "agent:" + match[1] + (match[2] ? "#" + match[3] : "")
  2. If rawReference matches /^agent:[a-z0-9-]+(#([a-z0-9-]+))?$/:
       return rawReference (already canonical)
  3. If rawReference matches valid DirectModelReference:
       return rawReference
  4. Otherwise:
       throw RAPclError("RAPCL_INVALID_REFERENCE", "Malformed invocation reference: " + rawReference)
```

---

### 4. Parsed Reference Representation

A parsed reference yields the structured interface:

```typescript
export interface ParsedInvocation {
  type: "agent" | "model";
  raw: string;
  normalized: string;
  target: string;        // AgentId or ProviderPart/ModelPart
  provider?: string;    // Extracted provider for direct model
  model?: string;       // Extracted model for direct model
  variant?: string;     // Optional variant identifier
}
```

---

### 5. Behavioral Scenarios (Gherkin Acceptance Contract)

```gherkin
Feature: Invocation Grammar and Normalization

  Scenario: Parse and normalize shorthand agent reference
    Given the invocation reference string "a:sentinel#fast"
    When the reference is parsed
    Then the parsed type is "agent"
    And the target agent ID is "sentinel"
    And the variant is "fast"
    And the normalized representation is "agent:sentinel#fast"

  Scenario: Parse direct model reference with vendor tags and variant
    Given the invocation reference string "openrouter/anthropic/claude-sonnet-4.5#high"
    When the reference is parsed
    Then the parsed type is "model"
    And the provider is "openrouter"
    And the model is "anthropic/claude-sonnet-4.5"
    And the variant is "high"
    And the normalized representation matches the raw input

  Scenario: Agent variant and provider variant references share one syntax
    Given the invocation reference string "a:todd#agy-neon"
    When the reference is parsed
    Then the parsed type is "agent"
    And the target agent ID is "todd"
    And the variant is "agy-neon"
    And the normalized representation is "agent:todd#agy-neon"
    And the parser does not decide whether "agy-neon" is an Agent variant or a provider variant

  Scenario: Reject a second variant segment
    Given an invocation string "agent:todd#agy-neon#high"
    When the reference is parsed
    Then parsing MUST throw an error with code "RAPCL_INVALID_REFERENCE"

  Scenario: Reject malformed agent references
    Given an invocation string "agent:INVALID_NAME!"
    When the reference is parsed
    Then parsing MUST throw an error with code "RAPCL_INVALID_REFERENCE"

  Scenario: Reject ambiguous references missing required prefixes or slashes
    Given an invocation string "just-a-bare-word"
    When the reference is parsed
    Then parsing MUST throw an error with code "RAPCL_INVALID_REFERENCE"
```
