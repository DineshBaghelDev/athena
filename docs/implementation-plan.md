# Implementation plan

Milestones follow PRD §18. Every milestone is in the 1.0 scope. Each one ends in something usable and verifiable. Task IDs (`M1-03`) are stable so they can become Athena tasks once the board exists (dogfooding from M2 onward).

Conventions:
- **Exit** is the check that closes a milestone. Record it in [../audit/README.md](../audit/README.md).
- Spikes S1–S4 are defined in [architecture.md §6](architecture.md#6-technical-risks-and-spikes-do-these-first).
- Before adding or upgrading any library, check its current docs with Context7 and pin exact versions.

---

## M0 — Scaffold and tooling
| ID | Task |
|---|---|
| M0-01 | pnpm workspace: `apps/desktop`, `packages/{core,fs,cli,mcp,conformance}`, shared `tsconfig` (strict), ESLint and Prettier. |
| M0-02 | Tauri v2 + React + Vite app in `apps/desktop`. Runs `pnpm tauri dev` on Windows. Minimal capabilities and strict CSP. |
| M0-06 | Tailwind v4 + shadcn/ui (`init --base radix`). Add the base components (button, input, select, dialog, sheet, dropdown-menu, context-menu, tooltip, popover, tabs, command, sidebar, resizable, table, sonner, form, badge, card, scroll-area, skeleton) and the light/dark theme tokens. |
| M0-03 | Vitest across packages, fast-check, and a `cargo test` harness for `src-tauri`. |
| M0-04 | `fixtures/projects/`: `basic` (every file type), `malformed`, `large-1000` (generated), `crlf-bom`. |
| M0-05 | CI (GitHub Actions, windows-latest and macos-latest): lint, typecheck, unit tests, cargo test. No release jobs yet. |

**Exit:** a fresh clone runs `pnpm i && pnpm test && pnpm tauri dev` on Windows. CI is green on both operating systems.

## M1 — Foundation: formats, IO and shell
| ID | Task |
|---|---|
| M1-01 | **Spike S1**: segmenter, YAML Document edits and splice application, with a property test for the no-op round trip. |
| M1-02 | zod schemas for all file types and blocks (spec §2, §4). Diagnostics model. |
| M1-03 | Parse into models for project, settings, task, doc, diagram and layout. Keep the last valid model on error. |
| M1-04 | `planEdit` for frontmatter keys, managed blocks, checklist toggles and section append. Canonical block emitter (spec §3.4). |
| M1-05 | Reference grammar, resolver (element → explicit anchor → slug), backlinks. |
| M1-06 | Workspace index: load, incremental patch, MiniSearch full text, duplicate-ID handling. |
| M1-07 | Validation rules: schema, refs, dependency cycles, statuses, duplicate IDs. |
| M1-08 | `@athena/fs`: root boundary, lock, `writeFileCas`, chokidar watcher, echo suppression. |
| M1-09 | Rust host: the same protocol as Tauri commands, plus `notify` watcher events to the UI. |
| M1-10 | **Spike S3**: conformance suite with concurrent Rust and Node stress writes (10k writes, 0 lost updates). |
| M1-11 | Desktop shell: open/init project, explorer, tabs, command palette (Ctrl/Cmd+K), status bar, light and dark themes, inspector frame. |
| M1-12 | Conflict banner (reload / keep both; merge arrives in M4) and malformed-file badges. |
| M1-13 | `WorkspaceAdapter` interface with Tauri and in-memory implementations. Playwright smoke test against the browser build. |

**Exit:** open `fixtures/basic`. Editing any file externally updates the UI in under 1 s. A concurrent write produces a conflict banner, never a silent overwrite. All round-trip properties pass.

## M2 — Agent loop thin slice
| ID | Task |
|---|---|
| M2-01 | Board: settings-driven columns, drag between and within columns (dnd-kit), sparse order, list view, filters. |
| M2-02 | Task editor: fields, checklist, sections, links, dependencies, derived blocked state. |
| M2-03 | Quality gate on moving into Ready, with an inline reason. |
| M2-04 | Claims: claim, release, expiry, human override. |
| M2-05 | Docs editor: CodeMirror 6 source, sanitised preview, split view, outline, `[[ref]]` links, backlinks, templates. |
| M2-06 | Write policy engine (spec §7), shared by all entry points. |
| M2-07 | Task brief and context pack (spec §8.5), with copy-to-clipboard in the UI. |
| M2-08 | `athena` CLI: `init`, `validate`, `ls`, `show`, `search`, `task …`, `brief`, `pack`, `run record`. |
| M2-09 | `athena-mcp` (MCP SDK v2, stdio): read, task and run tools plus `validate_workspace`. |
| M2-10 | **Spike S4**: bun-compiled `athena-mcp` binary works with Claude Code and Codex on Windows. |
| M2-11 | Run records: create through MCP/CLI, and a run viewer on the task. |
| M2-12 | `integrate agents`: AGENTS.md/CLAUDE.md marked section and MCP config snippets. |
| M2-14 | Project starter kit (spec §13.1): detection, the default "Agentic project" kit, preview with per-file diffs, `athena init`, optional git init and commit, rules sync check, import of legacy context/decisions/progress/audit as a proposal. |
| M2-15 | Progress and Audit views (derived from board and runs) with Markdown export. |
| M2-13 | Dogfood: move this plan's remaining tasks into `.athena/tasks/` in this repo. |

**Exit (PRD §18.2):** a real Claude Code session runs `next_task → claim_task → get_context_pack → (work) → record_run → update_task(review)` against a fixture project with no copy-paste. The board reflects every step live. An agent attempt to move a task into Ready is refused with `proposal_required`.

## M3 — Diagram editor
| ID | Task |
|---|---|
| M3-01 | React Flow canvas: node types for flowchart, architecture and mindmap. Zoom, pan, fit, minimap. |
| M3-02 | Text measurement and auto-sizing. ELK worker layout in TB and LR. Compound groups. |
| M3-03 | **Spike S2**: layout stability with model-order constraints, against the metric in PRD §7.4. |
| M3-04 | Directional + controls, Enter (sibling) and Tab (child), insert on edge, labelled edges. |
| M3-05 | Selection, multi-select, copy and paste, duplicate, delete, pin and unpin, reset layout. |
| M3-06 | Source view ⇄ visual view sync. An invalid source keeps the last valid graph and shows diagnostics. |
| M3-07 | Type-to-diagram shorthand. Outline paste. Mermaid flowchart import with diagnostics. |
| M3-08 | Templates (PRD §7.3) and save-as-template. |
| M3-09 | Anchors: copy reference (Ctrl/Cmd+Shift+C), node links, generated Mermaid preview block. |
| M3-10 | MCP `read_diagram` / `update_diagram` (policy-aware). |

**Exit:** the 20-node branching flow test passes with no manual positioning. The round trip is lossless on all fixtures. The stability metric is met, or an S2 decision is recorded.

## M4 — Collaboration: proposals, threads and inbox
| ID | Task |
|---|---|
| M4-01 | Proposal storage (spec §4.6). `create_proposal` and `create_plan` (MCP/CLI). |
| M4-02 | Semantic diff for diagrams, tasks and docs (spec §8.2). |
| M4-03 | 3-way merge and per-element accept (spec §8.3). Conflict resolution UI. Merge option added to the conflict banner. |
| M4-04 | Visual diff overlays: diagram in place, ghost cards on the board, rendered doc diff. |
| M4-05 | Review threads: create on any element, reply, resolve, outdated detection. MCP thread tools. |
| M4-06 | Questions: `ask`, `get_answer`, `wait_for_answer` (long call with a polling fallback). Answer UI. Promote to ADR. |
| M4-07 | Attention inbox and review mode with keyboard flow (A/R/C/J/K). |
| M4-08 | Optional OS notifications (off by default). |

**Exit:** the PRD §11.7 acceptance criteria pass. A proposal of 10 changes can be reviewed and partially accepted in under 2 minutes in a hallway test.

## M5 — Layout editor
| ID | Task |
|---|---|
| M5-01 | Layout model renderer (DOM, flex and grid) in a scaled frame. Desktop, tablet and mobile viewports. |
| M5-02 | Component library (PRD §8.1) with placeholder rendering. |
| M5-03 | Directional insert, split, wrap and unwrap, reorder (dnd-kit tree), duplicate, delete. |
| M5-04 | Resize handles that edit ratios and sizes within parent constraints. Inspector for layout properties. |
| M5-05 | Repeat into list and grid. Batch edit of repeated items. |
| M5-06 | Responsive overrides per viewport. Preview switcher. |
| M5-07 | Templates (PRD §8.2). Save as template. |
| M5-08 | Layout diff in proposals (inserted, moved, resized, relabelled). MCP `read_layout` / `update_layout`. |
| M5-09 | Explicit HTML/CSS export. |

**Exit:** the PRD §8.3 dashboard test (template → split → card grid → mobile) passes in under 1 minute. The round trip is lossless.

## M6 — Depth (P1)
| ID | Task |
|---|---|
| M6-01 | Data model editor (`athena-model`): entities, fields, relations, ER layout, export to SQL DDL, Prisma and TS types. |
| M6-02 | Sequence diagrams (`athena-sequence`): participants, messages, frames, text syntax. |
| M6-03 | State machine diagrams: states, transitions with event/guard, initial/final. |
| M6-04 | Layout component states and the screen flow map generated from `navigate`. |
| M6-05 | Task scopes and collision warnings. `next_task` scope warnings. |
| M6-06 | Traceability panel and coverage view (spec §13.4). |
| M6-07 | Live activity panel and "since you last looked" (spec §13.3). |
| M6-08 | IPC channel, `focus`/`highlight`, `athena://` deep links (spec §13.2). |
| M6-09 | `@athena/render`: headless ELK + SVG, `render_preview`, SVG/PNG export. |
| M6-10 | Plan import (spec §13.11) and `import_plan` MCP. |
| M6-11 | Integration-kit agent helpers: loop skill/prompt and "plan with me" workflow. |
| M6-12 | Design tokens (spec §13.12) in the layout editor and context packs. |
| M6-13 | Node status overlay from linked tasks. |
| M6-14 | Assisted workflows: built-in AI provider (keychain), context preview and consent, tasks from selection, generate diagram/layout/doc, reverse-engineer (spec §13.9). |
| M6-15 | GitHub and Git linking: branch/commit inference, `gh` status badges, create issue/PR description (spec §13.8). |
| M6-16 | Agent CLI launch with context pack (spec §13.10). |

**Exit:** each feature passes its acceptance check in the PRD. Data model and sequence models round-trip losslessly.

## M7 — Advanced (P2)
| ID | Task |
|---|---|
| M7-01 | API contracts (`athena-api`), editor, and OpenAPI 3.1 import/export (spec §13.6). |
| M7-02 | Drift detection for architecture and data models, as a `drift-report` proposal, plus `athena drift` (spec §13.5). |
| M7-03 | User-triggered verification runs written as run records (spec §13.7). |
| M7-04 | Agents view (spec §13.13). |
| M7-05 | Git conflict-marker detection and semantic merge (spec §13.13). |

**Exit:** drift is detected on a fixture repository with seeded drift, with no false positives on a clean fixture. The OpenAPI round trip works on a sample spec. A Git conflict on a diagram merges cleanly.

## M8 — Hardening and release
| ID | Task |
|---|---|
| M8-01 | Performance benchmarks in CI against the budgets in spec §12, using `fixtures/large-1000`. |
| M8-02 | Fault injection: interrupted writes, permission errors, malformed files, AV-locked renames on Windows. |
| M8-03 | Accessibility pass: keyboard-only flows, focus rings, labels, contrast, UI scaling. |
| M8-04 | Packaging: Windows (MSI/NSIS) and macOS (dmg, signed and notarised), with bundled `athena-mcp` sidecars. npm package for the CLI/MCP. |
| M8-05 | Release-gate audit against PRD §20. Every gate has recorded evidence. |

---

## Test strategy
| Layer | Tooling | What is covered |
|---|---|---|
| Core unit and property | Vitest + fast-check | Parse and serialise round trip, splice invariants, refs, validation, policy table, diff and merge laws (merge(base, x, base) = x; accept-all = proposed). |
| Golden files | Vitest snapshots on `fixtures/` | Canonical emission is byte-stable. Git-friendly diffs for common edits. |
| IO conformance | `packages/conformance` run against Node and Rust | CAS, locks, echo suppression, root boundary, symlink escape, concurrent stress. |
| MCP contract | SDK client in tests | Every tool's schema, policy refusals and error codes. |
| UI | Playwright on the browser build (in-memory adapter) | Editor flows, keyboard shortcuts, inbox and review mode. |
| Desktop E2E | tauri-driver (Windows) | Open project, external edit, conflict, sidecar launch. |
| Agent E2E (manual, recorded) | Real Claude Code and Codex sessions | The M2 and M4 exit scripts. Results go in the audit log. |
