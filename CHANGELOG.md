# Changelog

All notable changes to the **RAPCL** (Reusable Agent/Provider Contract Layer) specification, CLI, and reference implementation are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.2] - 2026-12-04

### Fixed
- Anchored `/rapcl` and `/build/` in `.gitignore` so `cmd/rapcl/` is always included in exported Git trees and release archives.

## [0.2.1] - 2026-12-04

### Added
- First public open-source stable release under the MIT license (`LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/`, and `CONTRIBUTING.md`).
- Standalone public normative specifications under [`docs/`](docs/) and cross-compiled Go CLI release archives (`linux/amd64`, `darwin/arm64`).

### Fixed
- Preserved strict variant `access: null` validation and own-property agent/provider lookups in `@rapcl/core`.

## [0.2.0] - 2026-12-03

### Added
- **Agent variants** ([`docs/core-architecture.md`](docs/core-architecture.md), [`docs/resolution-and-merge.md`](docs/resolution-and-merge.md)):
  - New vocabulary: an Agent is a persona; an engine is its harness (`access`) plus its Provider, with an optional Provider variant; an Agent variant (`agents.<agent-id>.variants.<variant-id>`) swaps the engine and keeps the persona.
  - An Agent variant accepts only `provider`, `providerVariant`, and `access`, each defaulting to the Agent's own. It cannot nest and cannot redefine the persona.
  - Resolution of `agent:<agent-id>#<variant>` looks the variant up among the Agent's variants first and then among the variants of the Agent's Provider. An Agent variant wins over a Provider variant of the same name.
  - `schema/agents.schema.json`: `variants` on `agentDefinition` (`agentVariant`, `additionalProperties: false`); the access definition moved to `$defs/access` and is shared by Agents and Agent variants.
  - `rapcl doctor` validates Agent variants: kebab-case identifiers, the closed set of fields, the referenced Provider, the referenced Provider variant, and the access definition.
  - `@rapcl/core`: `AgentVariantDefinition` and `AgentEngine` types, `selectAgentEngine(config, agentId, variantId?)`, an optional `variantId` on `getAgentAccess`, and `providerId`, `agentVariant`, and `providerVariant` on the resolved Agent invocation.
  - Unit tests (`agent-variants.test.ts`, `config_test.go`) and conformance fixtures for the default engine, engine swap, inheritance, Provider variant fallback, name precedence, and error cases.
- **Architectural boundary and runtime responsibility specifications** ([`docs/core-architecture.md`](docs/core-architecture.md)):
  - Canonical responsibility statement: *"RAPCL standardizes access to agents; it does not run them."*
  - Strict orthogonality invariant between Provider (inference backend) and Harness/Adapter (execution/access mechanism).
  - Public normative technical specifications organized under [`docs/`](docs/).
- **Agent Access Adapter Contract** ([`docs/access-adapter-contract.md`](docs/access-adapter-contract.md)):
  - Extended `schema/agents.schema.json` with Draft 2020-12 `access` object supporting four core transports: `command`, `http`, `socket`, and `custom`.
  - Strict property validation and discovery isolation (`listAgents()` and `getAgent()` exclude internal `access` configurations; `getAgentAccess(config, agentId)` resolves trusted access definitions).
  - Lifecycle non-interference invariant rejecting runtime supervision properties (`pid`, `restart`, `container`, `supervision`, `schedule`, `loop`).
- MIT `LICENSE`, `THIRD_PARTY_NOTICES.md`, `licenses/` directory, and `CONTRIBUTING.md`.

### Changed
- `agents.json` supports `variants` on an Agent while keeping Agent inheritance (`extends`) forbidden.
- Unknown-variant errors on Agent references list declared Agent variants when present.

## [0.1.0] - 2026-09-11

### Added
- Initial pre-1.0 specification of RAPCL architecture and normative contracts ([`docs/`](docs/)).
- JSON Schemas (Draft 2020-12) under `schema/`.
- Canonical examples covering cloud, local, variants, shared capabilities, harnesses, and local model overrides.
- Go administrative CLI (`cmd/rapcl`: `config`, `apply`, `doctor`, `harnesses`).
- TypeScript reference implementation (`@rapcl/core`) and cross-language conformance test suite (`conformance/`).
