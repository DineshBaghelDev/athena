# Athena

Plan visually with your coding agents, approve in one click, let them build in parallel, and always see what changed and why.

Athena is a local-first desktop workspace (Windows and macOS) for:
- process diagrams
- system designs
- quick wireframes
- tasks with approval gates
- docs.

Agents connect through MCP or CLI, or by editing files directly. Everything is stored as Markdown in your repository.

## Run the prototype

Requires Node 22.18+ and pnpm. From the repository root:

```sh
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173`. Northstar opens on the **Streaming retries** proposal. Switch between **Current** and **Proposed**, then approve the change or send review feedback. Approval applies the diagram change in the session and moves the linked task to **Ready**. Open the task to view its context pack, simulate an agent claim, report demo checks, and verify it. Use the **Prototype** menu to reset the session.

## Try the agent tool

```sh
pnpm athena ls
pnpm athena show diagram-ingestion
pnpm athena task next --approved
pnpm athena pack task-retry-routing --approved
pnpm athena demo
```

Append `--json` for machine-readable CLI output. For MCP, run `pnpm mcp` locally or configure an MCP client to launch `node` with the absolute path to `packages/mcp/src/main.ts` as its only argument. The server exposes seven tools over stdio, including `read_document`, `read_diagram`, `next_task`, and `get_context_pack`. Read tools start from the bundled workspace. Where supported, `approved: true` previews the approved scenario for that request.

The browser, CLI and MCP read the same Markdown sample. Browser changes last for the current session. CLI and MCP simulations run independently and leave the files untouched. Agent claims and run results are simulated. The Tauri host, real project writes and cross-process coordination are part of the production milestones.

Run `pnpm test` for the workflow and stdio checks and `pnpm build` for a type-checked production bundle.

## Docs

Start at [docs/README.md](docs/README.md). Product: [docs/PRD.md](docs/PRD.md). Engineering: [docs/architecture.md](docs/architecture.md), [docs/technical-spec.md](docs/technical-spec.md), [docs/implementation-plan.md](docs/implementation-plan.md).

## Requirements for native development

Node 22+, pnpm, Rust (stable), Bun (for compiling the MCP sidecar), and the Tauri v2 prerequisites for your OS.
