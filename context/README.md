# Product context

## Brief

Coding agents now write code faster than people can specify, review and steer it. Athena is a local-first desktop workspace where a developer and their coding agents plan together visually:
- process diagrams, system designs and quick wireframes
- tasks with approval gates
- Markdown docs.

Agents draw their plans as proposals. The human reviews them as visual diffs and approves with one action. Agents then claim approved tasks, pull scoped context and record their runs. Everything is Markdown in the repository.

The goal is **fast and controlled agentic development**: swift planning, clear visual communication between human and agent, and explicit control over what agents change.

## Constraints

- All persistent project data is Markdown inside the project folder. No database, no app cache for records, no backend, no accounts.
- Offline by default. No telemetry. AI providers are optional and opt-in.
- Windows and macOS.
- Agents connect through MCP or CLI, or by editing files directly. Every path shares one validation and write-policy engine.
- No built-in autonomous coding agent. Athena coordinates external agents (Claude Code, Codex and others).

## Assumptions

- The primary user is a solo developer directing agents on Windows (pnpm, Rust, Bun and Node are installed). Teams collaborate through Git.
- MCP clients support stdio servers. Long-running tool calls are optional (polling fallback).

## Handoff

See [../docs/progress.md](../docs/progress.md) for current state and next action.
