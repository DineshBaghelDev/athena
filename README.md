# Athena

Plan visually with your coding agents, approve in one click, let them build in parallel, and always see what changed and why.

Athena is a local-first desktop workspace (Windows and macOS) for:
- process diagrams
- system designs
- quick wireframes
- tasks with approval gates
- docs.

Agents connect through MCP or CLI, or by editing files directly. Everything is stored as Markdown in your repository.

**Status:** pre-implementation. The specification is complete and the M0 scaffold is next.

## Docs

Start at [docs/README.md](docs/README.md). Product: [docs/PRD.md](docs/PRD.md). Engineering: [docs/architecture.md](docs/architecture.md), [docs/technical-spec.md](docs/technical-spec.md), [docs/implementation-plan.md](docs/implementation-plan.md).

## Requirements (development)

Node 22+, pnpm, Rust (stable), Bun (for compiling the MCP sidecar), and the Tauri v2 prerequisites for your OS.
