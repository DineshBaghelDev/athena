# Architecture

Status: proposed (pre-implementation). Companion docs: [technical-spec.md](technical-spec.md) (formats, protocols, APIs) and [implementation-plan.md](implementation-plan.md) (milestones).

## 1. Shape of the system

Athena is three programs over one folder of Markdown files:

```mermaid
flowchart TB
  subgraph Project["Project folder (source of truth)"]
    MD[".athena/**/*.md<br/>AGENTS.md / CLAUDE.md"]
  end

  subgraph Desktop["Desktop app (Tauri v2)"]
    UI["React UI<br/>editors, board, inbox"]
    CoreW["@athena/core<br/>(in webview)"]
    Rust["Rust host<br/>fs commands, watcher, IPC endpoint"]
    UI --> CoreW
    CoreW --> Rust
  end

  subgraph Agents["Agent side"]
    MCP["athena-mcp<br/>(MCP server, stdio)"]
    CLI["athena CLI"]
    CoreN["@athena/core + @athena/fs<br/>(Node/Bun)"]
    MCP --> CoreN
    CLI --> CoreN
  end

  Rust <--> MD
  CoreN <--> MD
  MCP -. "focus / highlight<br/>(local IPC, optional)" .-> Rust
  ExtAgent["Claude Code, Codex,<br/>any agent"] --> MCP
  ExtAgent -- "plain file edits" --> MD
```

- **The files are the only shared state.** The desktop app, MCP server, CLI and agents editing files by hand never talk to each other to stay consistent. They coordinate through the file write protocol (technical-spec §6). The one exception is the optional, transient `focus`/`highlight` channel.
- **One brain, two IO adapters.** All domain logic lives in the pure TypeScript package `@athena/core`: schemas, parsing, surgical serialisation, references, validation, write policy, diff/merge, context packs and `next_task`. The desktop runs it in the webview. The CLI and MCP run it in Node/Bun. Only the *IO adapter* differs: Rust commands on desktop, `@athena/fs` on Node.

## 2. Repository layout (monorepo)

```text
athena/
  apps/
    desktop/                 # Tauri v2 app
      src/                   # React + TS UI (Vite)
      src-tauri/             # Rust host: fs, watcher, locks, IPC, sidecar spawn
  packages/
    core/                    # @athena/core — pure TS, no IO, no DOM
      src/schema/            # zod schemas per file type and managed block
      src/parse/             # file → segments → models (frontmatter, blocks, sections)
      src/serialize/         # surgical edits back to source text
      src/refs/              # reference grammar, resolver, backlinks
      src/validate/          # workspace validation rules
      src/policy/            # write policy evaluation
      src/diff/              # semantic diff + 3-way merge per model kind
      src/tasks/             # board ordering, quality gate, claims, next_task
      src/context/           # briefs and context packs
      src/workspace/         # in-memory index (docs, elements, search)
    fs/                      # @athena/fs — Node IO adapter: load, watch, write protocol, locks
    render/                  # @athena/render — headless layout + SVG (ELK) for previews/exports (P1)
    cli/                     # `athena` CLI
    mcp/                     # `athena-mcp` MCP server
    conformance/             # write-protocol + round-trip suites run against both adapters
  fixtures/
    projects/                # sample .athena workspaces (valid, malformed, large)
  docs/  context/  audit/
```

Tooling: pnpm workspaces for TypeScript and a Cargo workspace for the Tauri host. TypeScript runs in strict mode. Vitest is used for tests and fast-check for property tests.

## 3. Components

### 3.1 `@athena/core` (pure)
- **Input:** file paths and text. **Output:** models, diagnostics and *edit plans* (lists of text splices). It never touches the disk, which keeps it identical in the webview and in Node, and makes it fast to test.
- **Surgical serialisation.** Editors change models, and core turns each change into minimal text splices over the original source: one YAML frontmatter key, one managed fenced block or one checklist line. Unknown content, comments and formatting outside the touched span are never rewritten (spec §3.5).
- **Workspace index.** Maps `docId → DocRecord`, `ref → element`, backlinks and a full-text index (MiniSearch). It is rebuilt on open and patched incrementally on file events.

### 3.2 IO adapters
| Concern | Desktop (Rust host) | Node/Bun (`@athena/fs`) |
|---|---|---|
| Read / list | Tauri commands (`read_file`, `list_tree`) | `node:fs/promises` |
| Atomic write with compare-and-swap (CAS) | `write_file_cas` command | `writeFileCas()` |
| Cross-process lock | Lock directory in OS temp (spec §6.2) | same mechanism |
| Watch | `notify` + debouncer, events emitted to UI | chokidar (pure JS, bun-compile safe) |
| Root boundary | `canonicalize` + prefix check | `realpath` + prefix check |

The write protocol is implemented twice, once in Rust and once in TS. It is deliberately small (lock → hash check → temp write → fsync → rename → unlock). Both versions must pass the same conformance suite (`packages/conformance`), including tests where both processes write at once. All complex logic stays single-sourced in TS.

### 3.3 Desktop UI
- **State.** Zustand stores: `workspace` (the index, mirrored from core), `editors` (open tabs, undo stacks, selections), `ui` (panels, theme, highlights) and `inbox` (derived).
- **Edit cycle.** User action → editor model mutation → `core.planEdit()` → splices → `core.policy` (always allowed for the human) → `write_file_cas` → watcher echo suppressed (spec §6.4) → index patched.
- **Undo/redo.** Each editor keeps its own stack of model snapshots. An undo is a new write, not a file revert.
- **Diagram editor.** React Flow (`@xyflow/react`) renders. Layout runs in a Web Worker with ELK (`elkjs`). Node sizes are measured off-screen before layout.
- **Layout editor.** Renders the wireframe model as real DOM using CSS flex and grid inside a scaled frame. The model maps 1:1 to CSS properties, and the same mapping drives HTML/CSS export.
- **Components.** All generic UI comes from shadcn/ui (Radix base, Tailwind v4) in `src/components/ui/`. That covers the shell (Sidebar, Resizable), the palette (Command), dialogs, menus, forms, tables (TanStack) and toasts (Sonner). Custom components are written only for domain surfaces. See spec §14.
- **Board.** dnd-kit with sparse ordering numbers (spec §4.4).
- **Docs.** CodeMirror 6 source editor and a unified/remark → rehype-sanitize preview. Mermaid uses `securityLevel: 'strict'`.
- **Runs in a plain browser too.** The UI talks to a `WorkspaceAdapter` interface. Tauri provides one implementation. A dev/test implementation (in-memory, or HTTP to a local `@athena/fs` server) lets Playwright test the UI without Tauri.

### 3.4 MCP server and CLI
- `athena-mcp` uses the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server`, zod v4 input schemas) over stdio. It is project-scoped through `--root <path>`, and agent identity comes from `--agent <name>` or `ATHENA_AGENT`.
- The `athena` CLI is a thin command layer over the same operations as MCP. Every MCP tool has a CLI equivalent.
- **Distribution.** Compiled to single binaries with `bun build --compile` per OS. They are shipped as Tauri sidecars (`bundle.externalBin`) and also published to npm for `npx`. Dependencies must stay pure JS (no native addons) to remain bun-compile safe.

### 3.5 Optional live channel (P1)
When the desktop app opens a project, it starts a loopback HTTP/WebSocket endpoint on a random port with a random token. It writes `{port, token, pid}` to `<os-temp>/athena/ipc/<sha256(canonical-root)>.json`. This is transient and outside the project. MCP `focus`/`highlight` reads that file and posts to the endpoint. If the file is missing or stale, the tools return `app_not_running`, which is not an error for the agent's flow.

## 4. Key data flows

**External agent edit (plain file write)**
1. The watcher sees the change and reads the file.
2. If the content hash equals the last self-write, the event is ignored. Otherwise it is parsed.
3. The index is patched.
4. Open editors with no unsaved state reload in place and mark changed elements. An editor with in-flight local edits gets the conflict banner (spec §6.5).

**MCP mutation**
1. The tool handler resolves refs, builds the change and evaluates the write policy.
2. If policy says `proposal_required`, the handler returns that error. The agent must then call `create_proposal`, unless the tool is a proposal tool itself.
3. Validation runs, then `writeFileCas` with the base hash the agent read.
4. The desktop app (if open) sees the change through its watcher.

**Proposal accept (per element)**
1. Core loads `base/`, `files/` and the current target, then computes `diff(base→proposed)` and `diff(base→current)`.
2. The UI shows the proposed changes. When the user selects elements, core 3-way merges only those changes into the current model.
3. The result is written with CAS, and the per-element outcomes are recorded in `proposal.md`.

## 5. Cross-cutting rules
- **No persistence outside the project** except transient OS-temp locks and the IPC descriptor. Nothing in app data, no SQLite and no localStorage for project records. Window size and theme may use the OS app-config directory because they are not project data. Revisit this if the user objects.
- **No network by default.** Tauri CSP blocks remote origins. The only exception is optional AI providers, configured explicitly (P1).
- **Tauri capabilities are minimal.** No generic shell plugin. Sidecar spawn is scoped to the bundled `athena-mcp`. Filesystem access goes through Athena's own commands, which enforce the project root.
- **Determinism.** Same model → same bytes. Key order comes from the schema, managed lists use one entry per line, and there are no timestamps that churn on save.

## 6. Technical risks and spikes (do these first)
| Spike | Question | Exit |
|---|---|---|
| S1 Surgical serialisation | Can we edit frontmatter keys, managed blocks and checklist lines without disturbing the rest, for real-world files (CRLF, BOM, odd YAML)? | Round-trip property test green on fixtures and fuzzed inputs. |
| S2 Layout stability | Does deterministic ELK layered layout with model-order constraints keep the mental map when 1–3 nodes are added? Or do we need persisted position hints? | The metric in PRD §7.4 is met on 20 generated graphs, or a decision to persist hints is recorded. |
| S3 Cross-process CAS | Does the mkdir-lock plus rename protocol hold under concurrent Rust and Node writers on Windows (AV scanners, open handles) and macOS? | Conformance stress test: 10k mixed writes with 0 lost updates. |
| S4 Bun-compiled MCP sidecar | Does the MCP SDK v2 plus chokidar compile and run as a single binary on win-x64, mac-arm64 and mac-x64? | Binary answers `tools/list` from Claude Code and Codex. |
