# RAPCL Technical Specifications

Normative specifications, resolution rules, acceptance contracts, and terminology for **RAPCL** (Reusable Agent/Provider Contract Layer).

Canonical boundary: **RAPCL standardizes access to agents; it does not run them.**

## Specifications

- [Core Architecture](core-architecture.md) — architectural tiers, data model, Agent variants, and external execution boundary invariants (`REQ-BND-*`).
- [Invocation Grammar & Normalization](invocation-grammar.md) — formal EBNF grammar, lexical rules, shorthand `a:`, and normalization (`REQ-INV-*`).
- [Resolution & Merge Semantics](resolution-and-merge.md) — Provider/Variant rules (`REQ-PROV-*`, `REQ-VAR-*`, `REQ-RES-*`), engine selection, 3-tier merge (`Provider ⊕ Variant ⊕ Overrides`), and error codes.
- [Agent Discovery API](agent-discovery-api.md) — agent and capability discovery (`REQ-DISC-*`, `REQ-SEC-*`), capability materialization, and secret redaction.
- [Agent Access Adapter Contract](access-adapter-contract.md) — declarative transports (`command`, `http`, `socket`, `custom`), `getAgentAccess`, and discovery isolation (`REQ-ACC-*`).
- [Model Catalog Service](model-catalog-service.md) — dynamic `models.dev` catalog integration, `rolling`/`pinned` caching, and `models.local.json` override precedence (`REQ-CAT-*`).
- [Terminology](terminology.md) — normative entity definitions separating static configuration declarations from resolved runtime descriptors.
