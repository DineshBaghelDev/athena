# Progress tracker

Updated: 2026-12-01

## Completed

- PRD v2 (`docs/PRD.md`): vision, human–agent loop, editors, communication layer, storage contract, delivery order. v1 archived.
- Technical docs: `architecture.md`, `technical-spec.md` (schema v1, refs, write protocol, policy, MCP/CLI), `implementation-plan.md` (M0–M7, spikes S1–S4, test strategy).
- Repository setup: docs system, `context/`, `audit/`, `AGENTS.md`/`CLAUDE.md`, git.

## Active

- None. Nothing has been implemented yet.

## Deferred

- P1/P2 scope listed in PRD §14.5–14.6 and implementation-plan M6.

## Known limitations

- The spec is a pre-implementation draft. Spikes S1–S4 may change parts of it (serialisation, layout persistence, locking, sidecar packaging).
- Performance budgets are targets and have not been measured.

## Next action

M0: scaffold the pnpm workspace and Tauri v2 app (check current versions with Context7 first), then start spike S1 (surgical serialisation).
