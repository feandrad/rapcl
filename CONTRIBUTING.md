# Contributing to RAPCL

Thank you for your interest in **RAPCL** (Reusable Agent/Provider Contract Layer), part of the **Hive** open-source toolset.

## Development & Publication Model

RAPCL is developed inside the upstream **Hive** engineering monorepo, which serves as the canonical source of truth for specification evolution, cross-language conformance verification, and release management.

This GitHub repository is the **official public distribution and collaboration interface**:

- **GitHub Issues** are open for specification feedback, bug reports, and adapter/SDK discussions.
- **GitHub Pull Requests** are open and welcome for external contributions.
- Public `main` advances strictly through automated, verified stable releases published from the upstream Hive release pipeline. Pull Requests are **not** merged directly onto `main` on GitHub.

## How External Pull Requests Are Integrated

1. Fork this repository and open a Pull Request against `main` describing the motivation, specification/schema impact, and conformance coverage.
2. Run the full Go and TypeScript verification suites locally before submitting:
   ```bash
   go vet ./...
   go test ./...
   pnpm install --frozen-lockfile
   pnpm run build
   pnpm run check
   ```
3. Maintainers review the Pull Request on GitHub.
4. Approved contributions are imported into the upstream Hive monorepo (preserving author attribution), validated through the release gates, and published back to this repository in the next stable release.

## Licensing

By submitting a contribution, you agree that your contribution will be licensed under the project's [MIT License](LICENSE). Any adapted third-party open-source material must use a MIT-compatible license and record attribution in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `licenses/`.
