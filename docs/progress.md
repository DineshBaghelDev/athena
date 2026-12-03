# Progress tracker

Updated: 2026-12-03

## Completed

- PRD v2 (`docs/PRD.md`): vision, human–agent loop, editors, communication layer, storage contract, delivery order. v1 archived.
- Technical docs: `architecture.md`, `technical-spec.md` (schema v1, refs, write protocol, policy, MCP/CLI), `implementation-plan.md` (M0–M7, spikes S1–S4, test strategy).
- Repository setup: docs system, `context/`, `audit/`, `AGENTS.md`/`CLAUDE.md`, git. Public repo: https://github.com/DineshBaghelDev/athena
- PRD v2.1 and spec v0.2: full 1.0 scope (P0–P2), project starter kit, extended feature specs (spec §13), UI component library (spec §14). Plan extended to M0–M8.
- Northstar prototype previews parts of M0 and M2 with browser-based proposal review, a task board, a shared Markdown fixture and workflow model, a CLI and a stdio MCP server.
- The browser, CLI, and stdio server now share a writable Markdown workspace. The working slice includes proposal creation and review, task creation and claims, context packs, reported checks, and verification. It covers parts of M2-02 through M2-11 and the whole-diagram review path.
- Kanban cards move between columns and reorder within them with pointer or keyboard input. The diagram opens on Current and supports inline directional creation, placement on blank canvas, and renaming. These cover the drag portion of M2-01 and the directional creation portion of M3.
- The board previews the exact drop position and opens task details on demand. The canvas arranges connected nodes, saves manual placement, and supports session undo and redo. A workspace switcher opens tasks, diagrams, documents, and reviews by name or ID.
- Pulling a connector from a canvas box reserves a placement and opens its label for direct typing. The workspace opens blank by default and surfaces only pending agent changes in the review navigation.
- A connector can link existing boxes by pointer or keyboard while keeping their positions. Selected connectors can be labeled or removed, and those edits participate in canvas history.
- The local workspace can create, edit, and preview Markdown briefs. A brief can open a linked screen with an editable nested layout and desktop, tablet, and phone previews.
- A screen or selected block can draft tasks. A connected agent can propose a screen layout and dependent tasks together, with a visual comparison and explicit approval before the changes are applied. The user queues the drafts, and required run checks plus human verification unlock downstream work. This covers parts of M2-05, M2-07, M4-01, M4-04, and M5-01 through M5-08.
- Layout editing now supports placing block, row, and grid presets from a palette, dragging blocks between sections, and resizing selected blocks on the desktop canvas. These cover the placement and reordering portion of M5-03 and the direct sizing portion of M5-04.
- Edge and corner resizing now works across desktop, tablet, and phone projections. Grids reclaim empty columns, navigation blocks can contain editable children, and explicit Preview supports sample form interactions and linked-screen navigation.
- Layout blocks have directional insertion controls with local rows and stacks, and layouts preview and save property edits as they change. Delete removes selected layout subtrees or diagram nodes through the guarded write path, with diagram undo.
- Docs opens in a continuous Tiptap editor with live formatting, keyboard shortcuts and undo. The Source view exposes the same Markdown draft and handles syntax outside the visual editor's schema.
- Projects can be created and opened in the local app. The connection dialog copies the project-specific Codex command and MCP configuration.

## Active

- Production milestones remain open.

## Deferred

- Nothing. Every feature is in the 1.0 scope. Only the PRD §19 exclusions stay out.

## Known limitations

- The spec is a pre-implementation draft. Spikes S1–S4 may change parts of it (serialisation, layout persistence, locking, sidecar packaging).
- Full performance budgets remain unmeasured. The audit log records a local measurement of unchanged workspace polling.
- The local app uses the Node adapter. Each review applies changes to one existing diagram or screen. It refuses a stale base and requires re-review. Native integration and the Rust conformance suite remain open.
- The current layout editor provides structured blocks and review-width previews. Section split, wrap and unwrap, proportional resize, per-device arrangement editing, HTML/CSS export, and review threads are still planned.

## Next action

Complete M0 with the native Tauri host, separate workspace packages, and CI. Then start spike S1.
