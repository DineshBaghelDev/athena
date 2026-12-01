# Athena agent instructions

## Project and scope

Athena is a local-first desktop workspace (Tauri v2 + React + TypeScript) where a developer and coding agents plan together: diagrams, system designs, wireframes, tasks and docs. Agents propose, humans approve visually, and agents execute approved tasks. Every persistent record is Markdown in the user's project folder. Agents connect through an MCP server and CLI that share the app's validation and write policy.

- Stack: pnpm workspaces (TypeScript, strict), Tauri v2 (Rust host), React, Vite, shadcn/ui (Radix) + Tailwind v4 + lucide-react, React Flow + ELK, CodeMirror 6, dnd-kit, Zustand, zod v4, `yaml`, unified/remark, MCP TypeScript SDK v2, Vitest, fast-check, Playwright.
- Apply YAGNI. Build the current milestone only. Prefer established libraries over custom code. **Use shadcn/ui components for all generic UI** (add them with the shadcn CLI). Never hand-build buttons, dialogs, menus, tables or similar. The exceptions are the core contract pieces (surgical serialisation, write protocol, policy, diff/merge), which are deliberately ours.
- Act as an engineer: inspect first, find the actual problem, decide, implement, verify. Ask only when missing information materially changes scope.

## Where things are (read only what the task needs)

Start with `docs/README.md`. It maps each task to the one or two files worth reading.

- `context/README.md`: product brief, constraints, assumptions.
- `docs/PRD.md`: product behaviour (v2). `docs/archive/PRD-v1.md` is superseded.
- `docs/architecture.md`: packages, IO adapters, data flows, spikes.
- `docs/technical-spec.md`: file formats, refs, write protocol, write policy, algorithms, MCP/CLI API.
- `docs/implementation-plan.md`: milestones M0–M7 with task IDs and exit checks.
- `docs/decisions.md`: dated decisions with rationale. Append when making a material decision.
- `docs/progress.md`: completed, active, deferred, limitations, next action. Update at milestones.
- `audit/README.md`: verification evidence. Never claim a check ran when it did not.

## Non-negotiable product rules

- **Markdown-only storage.** No SQLite, IndexedDB/localStorage for records, app-data caches or backends for project data. Transient locks and IPC descriptors live in OS temp only.
- **One brain.** Domain logic (schemas, parsing, serialisation, refs, validation, policy, diff/merge, context packs) lives in `packages/core`, which is pure TS with no IO and no DOM. Do not duplicate it in Rust or in the UI.
- **Never silently overwrite.** Every write goes through the CAS write protocol (spec §6). The Rust and Node implementations must both pass `packages/conformance`.
- **Surgical edits.** Change only the spans you own. Keep unknown keys, comments, prose, line endings and BOM.
- **Project-root boundary** on every path, including resolved symlinks. No shell execution or network fetches from MCP/CLI tools.

## Implementation and verification

- Small, complete slices that map to implementation-plan task IDs.
- Check current docs with Context7 before adding or upgrading a library, and pin exact versions.
- Run `pnpm test` (and `cargo test` when touching `src-tauri`) after code changes. Use fixtures in `fixtures/projects/`. Record milestone checks in `audit/README.md`.
- If code and `docs/technical-spec.md` disagree, update one of them in the same change.
- Report what changed, what was verified and any remaining limitations.

## Git workflow

- Commit after coherent, verified milestones with meaningful messages. Stage only intended files and preserve unrelated user changes.
- Use the user's configured Git identity. Do not add the assistant as author, co-author, sign-off or attribution trailer.
- Never rewrite history, push without being asked, or commit secrets.

## Current documentation with Context7

Use the `ctx7` CLI for library, framework, SDK, API, CLI or cloud-service questions (syntax, configuration, migrations, setup). Resolve with `npx ctx7@latest library <name> "<concept>"`, then `npx ctx7@latest docs <id> "<concept>"`. Use at most three commands per question and put no secrets in queries. If the quota is exhausted, tell the user. Do not silently fall back to training knowledge.

## Instruction consistency

Keep root `AGENTS.md` and `CLAUDE.md` identical when project rules change.
