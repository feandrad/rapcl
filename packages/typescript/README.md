# @rapcl/core

**Reference Implementation for RAPCL (Reusable Agent/Provider Contract Layer)**

`@rapcl/core` is the official TypeScript reference implementation of the [RAPCL specification](../../docs/core-architecture.md).

## Features

- **Invocation parser and normalizer**: Full support for canonical `agent:<agent-id>[#<variant>]`, shorthand `a:`, and OpenCode-style `provider/model[#variant]`.
- **Pure deterministic resolution**: Resolves `EffectiveProvider` across the 3-tier precedence hierarchy (`Provider ⊕ Variant ⊕ Overrides`) without mutating base configurations.
- **Agent discovery & capability materialization**: Discovers agents, transparently materializes capability metadata, and prevents sensitive credentials from leaking into discovery descriptors.
- **Agent access adapter contract**: Resolves declarative connection parameters (`command`, `http`, `socket`, `custom`) for external harnesses via `getAgentAccess(config, agentId)` with strict discovery isolation.
- **Agent variants**: Resolves `agent:<agent-id>#<variant>` to the engine of an Agent variant (its provider, provider variant, and access) while keeping the persona, and falls back to a variant of the Agent's provider. `selectAgentEngine(config, agentId, variantId?)` and `getAgentAccess(config, agentId, variantId)` return the selected engine and its access.
- **Dynamic model catalog integration**: Integrates with [models.dev](https://models.dev/) with support for `rolling` and `pinned` caching strategies, and user-owned local metadata overrides (`models.local.json`).
- **Strict schema & semantic validation**: Validates configuration against JSON Schema (Draft 2020-12) and enforces semantic invariants (e.g., cross-file references, non-inheritance).

## Installation

```bash
# From a local RAPCL workspace checkout:
pnpm install --frozen-lockfile
pnpm --filter @rapcl/core build
```

## Quick Start

```typescript
import {
  loadConfig,
  resolveInvocation,
  listAgents,
  getAgentAccess,
} from "@rapcl/core";

// 1. Load workspace configuration
const config = await loadConfig("./config");

// 2. Discover available agents with materialized capabilities (access details are excluded)
const agents = listAgents(config);
console.log("Agents:", agents);

// 3. Resolve an invocation reference to an EffectiveProvider
const effective = resolveInvocation(
  config,
  "agent:sentinel#high",
  { timeout: 600 } // optional runtime overrides
);

console.log("Effective Provider:", effective);

// 4. Resolve private access adapter parameters for an external harness
const access = getAgentAccess(config, "tim-drake");
console.log("Agent Access:", access);
```

## Documentation

For full specification and architectural documentation, see [`docs/`](../../docs/README.md):
- [Core Architecture](../../docs/core-architecture.md)
- [Invocation Grammar](../../docs/invocation-grammar.md)
- [Resolution & Merge Semantics](../../docs/resolution-and-merge.md)
- [Agent Discovery API](../../docs/agent-discovery-api.md)
- [Agent Access Adapter Contract](../../docs/access-adapter-contract.md)
- [Model Catalog Service](../../docs/model-catalog-service.md)
- [Terminology](../../docs/terminology.md)
