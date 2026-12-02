# Athena — Product Requirements Document

**Version:** 2.1 | **Platform:** Windows and macOS | **Status:** Proposed | **Product:** Athena, an agentic coding planner

**Release scope:** every feature in this document ships in Athena 1.0. P0, P1 and P2 labels show build order and fallback priority only, not deferral.

> **v2.1:** all P1 and P2 features are now in the 1.0 scope. Added the project starter kit (§6.5), a multi-agent coordination view (§14.6), verification runs (§10.5) and GitHub linking. Specs are completed in `technical-spec.md`.

> **What changed from v1.0.** The product is now built around one idea: it is the *shared visual workspace where humans and coding agents plan, agree and hand off work*. The four editors are still here, but they now serve a controlled loop (shape → propose → review → approve → execute → verify). New in v2: agent-authored proposals with visual diffs, element-level anchors and review threads, an attention inbox for agent questions, approval gates and task claims for parallel agents, run records, scoped context packs, system-design diagram kinds (architecture, data model, sequence), traceability and a reordered delivery plan that ships the agent loop early. The Markdown-only storage contract has not changed.

---

## 1. Vision

Coding agents can now write code faster than people can specify, review and steer it. The bottleneck has moved from *writing code* to *agreeing on what to build* and *keeping control while agents build it*.

The product is a local-first desktop workspace where a developer and their agents share one visual planning surface. Both can create and edit the same diagrams, wireframes, tasks and docs. Every artifact is a readable Markdown file in the repository, so agents work with it natively and Git versions it.

**Product thesis:**

1. **Visuals are the fastest shared language.** A 12-node flow or a three-region wireframe communicates intent in seconds, where prose takes paragraphs. Agents should be able to *draw* their plans and humans should be able to *point* at things.
2. **Control comes from explicit agreement, not from slowing down.** Agents move fast inside approved boundaries. Anything that changes intent (architecture, requirements, UI structure, scope) is proposed, shown visually and approved with one action.
3. **The plan is the context.** The same files that humans review are the context agents load. Nothing has to be copied into a chat by hand.

**One-line pitch:** *Plan visually with your agents, approve in one click, let them build in parallel, and always see what changed and why.*

## 2. Problem

- **Planning friction.** Diagram tools need manual placement, sizing and connector management. Wireframe tools are built for pixel design, not structure. Planning in prose is slow to write and slow to review.
- **Lossy human–agent communication.** Intent passes through chat messages that scroll away. Agents restate plans as long text that is hard to review. Humans cannot easily say "change *this* box" to an agent.
- **Weak control over agent work.** Agents drift from agreed architecture, pick up unready work, collide with each other in parallel and report progress only in transient terminals.
- **Disconnected context.** Requirements, designs, tasks and code live in different tools. Agents get either too little context or the whole repository.

## 3. Users and core jobs

| User | Core jobs |
|---|---|
| **Solo developer directing agents** (primary) | Turn an idea into an approved plan in minutes; dispatch tasks to agents; review results; keep architecture coherent. |
| **Tech lead / small team** (secondary, via Git) | Share plans and designs through the repository; review agent proposals in pull requests; keep traceability from requirement to code. |
| **Coding agents** (first-class actor) | Read scoped context; propose diagrams, layouts and tasks; claim approved work; ask clarifying questions; record progress and verification results. |

## 4. Product principles

1. **Markdown is the source of truth.** The app is a lens over files. A project stays fully usable without the app.
2. **Humans and agents are both authors.** Every editor operation has an equivalent file edit and MCP/CLI operation, all with the same validation.
3. **Propose, then commit.** Structural changes by agents arrive as reviewable proposals by default. Routine progress updates (status, checklist, notes) can be written directly. The project decides where that boundary sits.
4. **Point, don't describe.** Every node, component, task, requirement and heading has a stable, copyable anchor that both humans and agents can reference.
5. **Structure first, pixels never.** Users describe structure and the app lays it out. Manual positioning is an override, not the workflow.
6. **Keyboard-first speed.** Every common action is reachable from the keyboard and the command palette.
7. **No silent loss.** No edit by a human, agent or tool silently overwrites another.

## 5. The core loop

```mermaid
flowchart LR
  A[Shape<br/>idea, docs, sketches] --> B[Propose<br/>agent or human drafts<br/>diagrams, layouts, tasks]
  B --> C[Review<br/>visual diff, comments,<br/>questions]
  C -->|changes requested| B
  C --> D[Approve<br/>tasks become Ready]
  D --> E[Execute<br/>agents claim tasks,<br/>scoped context]
  E --> F[Verify<br/>acceptance criteria,<br/>run records, review]
  F -->|follow-ups / drift| B
  F --> G[Done<br/>traceable to requirements]
```

Each stage maps to a concrete product surface:

| Stage | Human surface | Agent surface (MCP/CLI) | Files |
|---|---|---|---|
| Shape | Docs editor, quick diagram/wireframe | `read_*`, `search_context` | `docs/`, `diagrams/`, `layouts/` |
| Propose | Any editor (direct) | `create_proposal` | `proposals/` |
| Review | Review mode, visual diff, threads | `list_threads`, `reply_thread` | `reviews/`, `proposals/` |
| Approve | Accept/reject per element; move task to Ready | — (human only by default) | tasks, target files |
| Execute | Board, live activity | `next_task`, `claim_task`, `get_context_pack`, `ask` | `tasks/`, `inbox/` |
| Verify | Task review, run record viewer | `record_run`, `update_task` | `runs/`, `tasks/` |

---

## 6. Desktop workspace and UI

The workspace uses a compact desktop shell:

- **Left:** a collapsible project explorer with Diagrams, Layouts, Tasks, Docs and System sections.
- **Top:** editor tabs and the primary workspace switcher.
- **Centre:** the editing area.
- **Right:** a collapsible contextual inspector.
- **Bottom:** a status bar showing the active file, save status, Git branch, active agent claims and the inbox count.

Visual style:

- Neutral colours, sans-serif type, restrained blue accents, compact controls, and light and dark themes.
- No oversized headings, decorative dashboards or permanently visible inspectors.
- Elements an agent changed recently get a subtle, dismissible "changed" marker.

### 6.1 Project management (P0)
- Open an existing local project folder or initialise a new one. Initialising never modifies existing files outside `.athena/` unless the user asks.
- Create, rename, duplicate, move and delete pages and folders. Destructive operations need confirmation. Renames keep stable IDs, so references survive.
- Open multiple files in tabs. Use split panes, for example a diagram beside the task it links to.
- Search across files, titles, tags, IDs and anchors. Command palette on Ctrl/Cmd+K.
- Autosave, per-editor undo/redo, configurable keyboard shortcuts and external-change notifications.
- Switch between open projects and discover projects from their folders. Persistent settings live in project Markdown files.
- Import Markdown. Export the selected document or diagram. Image/SVG export is a user action and never becomes application storage.

### 6.2 Attention inbox (P0)
A single queue of everything that needs a human decision, ordered by blocking impact:
- open agent **proposals**
- agent **questions**, with blocking questions first
- tasks in **Review**
- unresolved **review threads** addressed to the user
- **validation problems**, such as broken references, dependency cycles and overlapping task scopes.

Every item opens in context, for example a proposal opens as a visual diff in its editor. Optional OS notifications fire when an agent asks a blocking question or finishes a task. They are off by default and set per project.

### 6.3 Review mode (P0)
A focused mode that steps through inbox items one at a time. It shows a side-by-side or overlay visual diff, has accept/reject/comment controls and uses keyboard shortcuts (`A` accept, `R` reject, `C` comment, `J`/`K` next/previous).

### 6.4 Live activity (P1)
- An activity panel built from file-watcher events and Git status. It shows which files and elements changed, who made the change (inferred from proposal, claim or run metadata when available) and a semantic summary such as "added 2 nodes, relabelled 1 edge".
- **"Since you last looked."** This compares each open document with the version that existed when the user last focused it. The data is held in memory, or taken from Git HEAD after a restart.

### 6.5 Project starter kit (P0)
`athena init`, or **New project** in the app, sets up a repository for agentic development in one step.

**Detect.** Athena reads the folder to infer the stack (`package.json`, `pyproject.toml`, `Cargo.toml`, `go.mod`, Tauri or Godot markers), the test command, whether Git exists and which agent files exist (`AGENTS.md`, `CLAUDE.md`, `.mcp.json`). If something can't be inferred, it asks at most three short questions: one-line product purpose, primary stack, and any hard constraints.

**Generate** (a preview is shown first and the user confirms):

| Output | Content |
|---|---|
| `.athena/project.md`, `.athena/settings.md` | Workspace identity, default board, write policy. |
| `.athena/docs/brief.md` | Product brief: purpose, constraints, assumptions, handoff. Replaces a hand-made `context/README.md`. |
| `.athena/docs/PRD.md`, `technical-spec.md`, `architecture.md` | Templates. An existing PRD found in the repo can be imported, and the original is archived to `.athena/docs/archive/`. |
| `.athena/docs/decisions/` | ADR folder. Decisions also come from answered agent questions (§11.5). Replaces a hand-made `decisions.md`. |
| `AGENTS.md` and `CLAUDE.md` | The marked Athena section (§14.4) plus **project rules**: scope and YAGNI, where-things-are map, verification, Git workflow, documentation lookup policy. Rules are kept identical in both files (see below). |
| `.gitignore`, `.gitattributes` | Stack-specific entries. Existing files are merged, never replaced. |
| MCP config | Snippets for Claude Code (`.mcp.json`) and Codex. Written only with confirmation. |
| Git | `git init` if missing and an initial commit, **only when the user ticks the option**. Uses the user's configured identity. |

**Progress and audit are live views, not files.** Athena replaces hand-maintained progress and audit files with:
- a **Progress** view: completed, active and deferred work from the board and milestones, known limitations from tasks labelled `limitation`, and the next action (the top Ready task)
- an **Audit** view: verification results aggregated from run records.

Both can be exported to Markdown on demand, for example `progress.md` in a PR.

**Kits.** The default kit is "Agentic project" (above). Users can save any project setup as a custom kit in `.athena/templates/kits/<name>.md` and reuse it across projects through a user-chosen kits folder.

**Rules sync.** Athena keeps `AGENTS.md` and `CLAUDE.md` project-rule sections identical. When one changes, validation flags the drift and offers a one-click sync in either direction.

**Existing projects.** Init on a project that already has `context/`, `docs/decisions.md`, `docs/progress.md` or `audit/` offers to import them: the brief becomes a doc, decision rows become ADRs, progress items become tasks, and audit entries become run records. Originals are left in place unless the user removes them.

**Acceptance criteria:** init on an empty folder produces a working workspace, agent files and an optional first commit in under 30 seconds, with at most three questions. Init on an existing repo never overwrites a file without showing a diff.

---

## 7. Diagram editor (P0)

### 7.1 Diagram kinds
| Kind | Priority | Notes |
|---|---|---|
| Flowchart / process | P0 | Process, start/end, decision, input/output, database, subprocess and note nodes. |
| Architecture (system design) | P0 | See §9.1. Services, datastores, queues, external systems and boundaries. |
| Mind map | P0 | Radial or tree layout. Converts to an outline. |
| State machine | P1 | States, transitions with event/guard labels, initial and final states. |
| Sequence | P1 | Participants, messages, activation, alt/loop frames. See §9.3. |
| Data model (ER) | P1 | See §9.2. |

### 7.2 Creation and interaction
- Add a first node from a quick-add menu, a shortcut or by typing in an empty canvas.
- Selected nodes show directional **+** controls on all four sides. Clicking one creates a connected node and focuses its text immediately. Confirming the text sizes the node and re-lays out the affected part of the graph.
- **Enter** creates a sibling and **Tab** creates a child in the current flow direction. Shortcuts are configurable per project.
- **Type-to-diagram.** A quick-entry bar accepts arrow shorthand such as `Login -> Valid credentials? -> [Yes] Create session | [No] Return error` and turns it into nodes and edges.
- Branches, labelled edges and multiple incoming or outgoing connections are supported. Inserting a node into an existing edge keeps the logical relationship.
- Nodes size to their content, with minimum and maximum widths and text wrapping. Users can override sizes.
- Automatic layout keeps spacing, minimises overlaps and routes connectors. Left-to-right and top-to-bottom graphs are supported.
- **Stable incremental layout.** Adding, removing or editing a few elements, including edits by an agent, must not reshuffle unrelated parts of the graph. This keeps the user's mental map. A full re-layout is an explicit action.
- Manually positioned nodes stay where they are while pinned and can be reset to automatic layout. Cycles and disconnected components are supported.
- Drag, multi-select, copy and paste, duplicate, delete, zoom, pan, fit-to-view and minimap.
- Group subprocesses and collapse groups. Link nodes to other diagrams, tasks, docs, layout screens or repository paths.
- Paste indented outlines or supported Mermaid flowcharts to generate editable graphs. Unsupported syntax produces diagnostics, not silent drops.
- An editable source view and a visual view exist for the same document and stay in sync.
- **Node status overlay (P1).** Nodes linked to tasks can show task status (not started, in progress, done or blocked), so a diagram doubles as a progress map.

### 7.3 Templates
System architecture, API request flow, authentication, user journey, decision tree, state machine, agent workflow, CI/CD pipeline, event-driven pipeline and mind map. Templates are instantiated with new stable IDs. Users can save their own templates as Markdown.

### 7.4 Acceptance criteria
- A user can create a branching 20-node diagram without manually positioning or resizing nodes.
- Inserting a node keeps the intended connectivity.
- When an agent adds three nodes to a 40-node diagram, nodes not adjacent to the change move by less than one node width.
- Reopening the file reconstructs all nodes, edges, groups and layout overrides.
- Invalid source changes never silently destroy the last valid graph. The editor shows the error and keeps rendering the last valid version.

---

## 8. Layout and wireframe editor (P0)

### 8.1 Creation and interaction
- Create desktop, tablet and mobile frames with editable viewport sizes.
- Start from a complete layout template or an empty frame.
- Directional **+** controls add sibling sections. **Split** creates a horizontal or vertical container and keeps the existing content.
- Nest, wrap, unwrap, reorder, duplicate and delete containers and components.
- Automatic flexbox/grid arrangement with configurable gap, padding, alignment, wrapping, grow/shrink, grid columns and width/height ratios.
- Resize proportions with handles. Adjacent sections adapt within the parent's constraints.
- Component library: navbar, sidebar, header, footer, text, button, input, select, checkbox, radio, toggle, search, card, list, table, tabs, modal, drawer, toast, avatar, badge, breadcrumb, pagination, empty state, image placeholder, chart placeholder and divider.
- Inline labels, realistic placeholder content, interaction notes and component descriptions.
- Repeat a component into rows, columns or grids. Batch-edit repeated items where practical.
- **Component states (P1).** Define default, loading, empty, error and disabled variants for a component or screen. Agents need these to build complete UIs.
- Responsive preview and frame navigation.
- **Screen flow map (P1).** Links between screens, such as "button → screen", show as a navigable journey graph that is generated from the layouts rather than drawn separately.
- A component tree, contextual toolbar and collapsible inspector. Ordinary layouts never need manual coordinates.
- Export structured layout data or generated HTML/CSS as an explicit action. Generated code is a starting point, not a production guarantee.
- **Lightweight design tokens (P1).** Project-level spacing scale, type scale and named colour roles in `settings.md`. Wireframes stay greyscale, but tokens are included in task briefs for implementing agents.

### 8.2 Layout templates
Dashboard, sidebar application, landing page, split-screen editor, chat interface, Kanban board, authentication, settings, list/detail, data table with filters, onboarding wizard, mobile application and blank frame. All templates are editable and can be saved as Markdown in the project.

### 8.3 Acceptance criteria
A user can create a dashboard from a template, split its content region, add a card grid and switch to a mobile preview without drawing individual rectangles. Nested structure, labels, sizing rules, states and links survive a save and reopen. An agent-authored layout file renders without manual fixes.

---

## 9. System design (P0 architecture, P1 data model and sequence, P2 API contracts)

System design tools are a set of diagram kinds whose elements carry engineering meaning that agents can act on.

### 9.1 Architecture diagrams (P0)
- Element kinds: client/app, service, function, database, cache, queue/topic, object storage, external system and actor.
- **Boundaries:** system, deployment or network zones and bounded contexts, drawn as nested groups with C4-style zoom levels (context → container → component). Users can drill into a boundary.
- Edges carry protocol or interaction labels (HTTP, gRPC, event or SQL) and a direction.
- Elements can link to repository paths, for example `services/auth/**`. This feeds task scopes (§10.4) and drift checks (§13).

### 9.2 Data model (P1)
- Entities with fields (name, type, nullable, key or unique, default), relationships (1–1, 1–N, N–M) and indexes, rendered as an ER diagram with automatic layout.
- Explicit export to SQL DDL, Prisma schema or TypeScript types as a starting point. Export is a user action and nothing is written automatically.
- Tasks can link to entities. Context packs include the relevant entity definitions.

### 9.3 Sequence diagrams (P1)
- Participants can be linked to architecture elements. Messages, return messages, activation, notes and alt/opt/loop frames are supported.
- Generated from a short text syntax and editable visually.

### 9.4 API contracts (P2)
- Endpoint list with method, path, request and response shapes referencing data-model entities, plus links to sequence diagrams.
- Import and export of an OpenAPI subset.

---

## 10. Tasks, board and execution control (P0)

### 10.1 Board
- Default columns: **Backlog → Ready → In Progress → Review → Done**. **Ready means the task is approved for execution**, and by default agents may only claim Ready tasks. Custom statuses and column order are allowed, but exactly one status must be marked as the "ready gate".
- Quick-create tasks inline. Drag between columns and reorder within a column.
- Task fields: title, stable ID, description, status, priority, labels, due date, optional assignee (a human or `agent:<name>`), milestone and checklist.
- Dependencies, a blocked state, and links to diagram nodes, layout components, docs, requirements and repository paths.
- Each task body contains requirements, implementation notes and explicit acceptance criteria.
- Board and list views. A dependency graph view and a milestone/roadmap view come once the board is stable (P1).
- Search, filter by status, priority, tag, assignee, milestone or agent, and sort.
- Task counts and progress. Completed checklist items are shown separately from completed tasks.
- Dependency references are validated and cycles are flagged. Dependent work is never marked complete automatically.

### 10.2 Task quality gate
A task can only move to Ready when it has a title, at least one acceptance criterion and resolved dependencies. Optional project rules can add requirements, for example "must have a scope" or "must link to a requirement". Failing rules are shown inline and the drag is refused with a reason.

### 10.3 Claims for parallel agents (P0)
- `claim_task` writes a claim (agent name, session reference and timestamp) to the task's frontmatter and moves the task to In Progress.
- A claim is an **advisory lease**. It expires after a configurable time unless renewed. Humans can release or reassign claims.
- Two agents cannot hold the same claim. The atomic-write and hash-check rules in §15 prevent races.

### 10.4 Scopes and collision warnings (P1)
- Tasks can declare `scope.paths` (globs) that they expect to touch.
- The board warns when two In Progress or Ready tasks have overlapping scopes, and suggests ordering them or running them on separate branches or worktrees.
- `scope.branch` can record the branch or worktree for the task. Athena never creates branches automatically. It can show the command for the user to run.

### 10.5 Verification
- Tasks can list **verification steps**, such as test commands or manual checks, under `verify:`. In P0 Athena **never executes** them. They are instructions for agents and people.
- Agents report results through `record_run`, as passed, failed or not run, with a short output excerpt.
- A task in Review shows its acceptance criteria next to the latest run record, so the reviewer can check each criterion.
- Running verification commands from the app as an explicit, per-invocation user action is a P2 option that must follow §11.4.

### 10.6 Task briefs and context packs (P0)
- **Task brief:** a copyable Markdown summary of the task, its acceptance criteria, linked elements (rendered as compact text) and source references.
- **Context pack:** a brief plus only the relevant excerpts of linked diagrams, layouts, docs sections, entities, decisions and dependency outcomes. It has a configurable token budget and lists anything it excluded.
- Available from the UI, the CLI and MCP (`get_context_pack <task-id>`).

### 10.7 Acceptance criteria
- Dragging a task changes its Markdown status and order.
- An external agent edit appears on the board without a restart.
- Finishing a checklist does not mark the task done unless the project is configured that way.
- Missing or invalid dependencies are surfaced.
- An agent cannot claim a Backlog task through MCP when the default policy applies.
- Two simultaneous claims on one task produce exactly one successful claim.

---

## 11. Human–agent communication layer (P0 unless noted)

This layer is the product's main differentiator.

### 11.1 Anchors and references
- Every addressable element has a stable reference of the form `<file-id>#<element-id>`. Examples: `diagram-auth#valid`, `layout-login#submit`, `doc-prd#req-login` and `task-auth`.
- **Copy reference** (Ctrl/Cmd+Shift+C) on any selection copies the reference with a short readable excerpt, ready to paste into an agent chat.
- **Send to agent (P1):** copies a reference bundle for a multi-selection, such as "these 3 nodes and this component", with a prompt stub.
- References in Markdown, task links and chat text resolve to clickable navigation. Broken references are flagged.
- **Deep links (P1):** a `athena://` URL scheme opens the app at a specific element. Agents can print these links in terminal output.

### 11.2 Agents point at things
- MCP `focus(ref)` and `highlight(refs, note?)` make the app open and transiently highlight elements, for example "this is the node I'm changing". Highlights are transient UI state and are never written to files.
- Shown only while the app is running. The call is a no-op if it is not.

### 11.3 Review threads
- Comment on any element: a node, edge, component, task, doc heading or proposal change.
- Threads are stored in `.athena/reviews/<target-id>.md` with element anchors (§15.3), so agents can read and reply.
- Threads can be open or resolved. Threads whose anchor was deleted are marked "outdated" and kept.
- Agents list and reply to threads through MCP. Resolving a thread is a human action by default.

### 11.4 Proposals and visual diffs
- An agent, or a human, can **propose** changes instead of writing directly. A proposal is a folder holding a summary file and the proposed versions of target files (§15.3).
- The app renders a **semantic visual diff** for each kind:
  - **Diagrams:** added, removed and changed nodes and edges are highlighted in place.
  - **Layouts:** inserted, moved, resized and relabelled components are shown.
  - **Tasks:** field-level changes are shown, and new tasks appear as ghost cards on the board.
  - **Docs:** a rendered text diff.
- The user can accept everything, reject everything or **accept per element**. Partial acceptance applies a semantic merge onto the current file. If the target changed since the proposal's base hash, the app shows a three-way merge.
- Accepted or rejected proposals are kept as Markdown records with their final status. Users can prune them manually.
- **Write policy** in `settings.md` decides what agents may write directly and what must be proposed. Sensible default:
  - **Direct:** task status, checklist items, implementation notes, run records, claims, and new tasks in Backlog.
  - **Proposal required:** diagrams, layouts, docs marked `protected: true` (for example the PRD and ADRs), task acceptance criteria, and moving tasks to Ready.
  - An **Autopilot** toggle per project relaxes this to direct writes for everything except protected docs. It is clearly shown in the status bar.

### 11.5 Questions inbox
- `ask(question, options?, blocking?, refs?)` creates a question file in `.athena/inbox/`. The question appears in the attention inbox with the referenced elements shown inline.
- The human answers in the UI by choosing an option or writing free text. The answer is written to the same file.
- Agents call `get_answer(id)` (non-blocking) or `wait_for_answer(id, timeout)` where the MCP client supports long-running calls.
- Answered questions can be promoted to a **decision record** (an ADR in `docs/decisions/`) with one click.

### 11.6 Agent-authored plans
- `create_plan` (MCP) takes a goal, a structured outline of tasks and optional diagram or layout drafts, and produces **one proposal**: new tasks in Backlog linked to new or updated diagrams. The human reviews the whole plan visually and approves it in one pass.
- **Plan import (P1):** paste a plan from an agent's plan mode, or any Markdown checklist or outline, and convert it to tasks with dependencies inferred from order and indentation. The user reviews the result before it is created.

### 11.7 Acceptance criteria
- An agent creates a proposal that adds two nodes and one task. The user sees both in the visual diff, accepts one node and the task, and rejects the other node. The resulting files contain exactly the accepted changes.
- An agent question appears in the inbox within one second of the file being written. Its answer is readable through MCP.
- A copied reference pasted into an agent chat is enough for the agent to read the exact element through MCP.

---

## 12. Documentation (P0)

- In-place editing of rendered Markdown blocks, with source editing and a rendered reading view. Optional split view remains part of the documentation editor design.
- Headings, tables, lists, checklists, code blocks, links, Mermaid preview and **embedded live views** of Athena diagrams and layouts, such as `![[diagram-auth]]`, rendered read-only with click-through.
- Document outline, search within the document and syntax highlighting.
- Templates for PRD, technical specification, architecture decision record (ADR), implementation plan, testing plan, release checklist and agent handoff note.
- **Addressable requirements.** Headings and list items can carry stable IDs in an invisible comment, for example `<!-- id: req-login -->`, so they can be linked from tasks and diagrams and counted for coverage (§13).
- `protected: true` frontmatter puts documents under the proposal-required write policy for agents.
- Link to diagrams, layouts, tasks and repository files with relative references. Show backlinks and broken links.
- Text and structured embeds are stored in Markdown. Existing images are referenced by repository-relative path. There is no separate binary asset store. Persistent inline images, if supported, are encoded in Markdown. Large binary attachments are out of scope for the MVP.

---

## 13. Traceability and project health

- **Traceability panel (P1).** For any requirement, diagram element or layout screen, shows the linked tasks, their status, run records and linked commits or PRs.
- **Coverage view (P1):** requirements with no tasks, Ready tasks with no acceptance criteria, layout screens not linked to any task, and architecture elements with no owning path.
- **Workspace validation (P0):** broken references, dependency cycles, schema errors, expired claims and overlapping scopes. Available in the UI, `athena validate` (CLI) and `validate_workspace` (MCP), and usable as a CI or pre-commit check.
- **Drift detection (P2).** Compares architecture elements and data models with repository evidence, such as missing services, unexpected dependencies between modules or schema mismatches. Findings arrive as review items with evidence and are never applied automatically.

---

## 14. Agent integration

### 14.1 Access surfaces (P0)
- **Markdown contract.** A documented file format (§15) lets any agent work on files directly. The app reacts to those edits live.
- **CLI** (`athena …`): for scripts, CI and agents without MCP.
- **MCP server:** project-scoped tools. It runs standalone or alongside the desktop app and shares the same validation and conflict engine.

### 14.2 MCP/CLI operations
| Group | Operations | Priority |
|---|---|---|
| Read | `list_documents`, `read_document`, `read_element(ref)`, `search_context`, `resolve_reference`, `get_context_pack` | P0 |
| Tasks | `list_tasks`, `next_task` (highest-priority Ready task with dependencies met and no scope collision), `claim_task`, `release_task`, `update_task`, `create_task` | P0 |
| Visual models | `read_diagram`, `read_layout`, `update_diagram`, `update_layout` (subject to write policy), `render_preview` (SVG/PNG to stdout for multimodal agents) | P0 |
| Collaboration | `create_proposal`, `create_plan`, `list_threads`, `reply_thread`, `ask`, `get_answer`, `wait_for_answer` | P0 |
| Execution | `record_run`, `focus`, `highlight` | P0 (`focus`/`highlight` P1) |
| Health | `validate_workspace` | P0 |

### 14.3 Guard rails (P0)
- Access is limited to the selected project root, including resolved symlinks.
- No arbitrary shell execution through Athena tools.
- Every mutation goes through the same schema validation, write policy and conflict checks as the desktop app. Refusals return machine-readable reasons, for example `proposal_required`, `stale_base` or `not_ready`, so agents can adapt.
- An agent identity (`agent:<name>`) is passed in each MCP session configuration and recorded on proposals, claims, threads and runs. It is not authentication. It is attribution for the human reviewer.

### 14.4 Integration kits (P0 basic, P1 extended)
- The project starter kit (§6.5) runs this as part of init. It is also available on its own for existing workspaces.
- A user-triggered setup generates or updates:
  - an **explicitly marked Athena section** in `AGENTS.md` and, if present, `CLAUDE.md`, without replacing existing instructions;
  - MCP client configuration snippets for Claude Code, Codex and generic MCP clients, shown for the user to apply or written only with confirmation.
- **P1:** optional agent-side helpers, such as a reusable skill or prompt that encodes the loop "`next_task` → `claim_task` → `get_context_pack` → implement → `record_run` → move to Review", plus a "plan with me" workflow that uses `create_plan`.
- Each agent's own permission and approval mechanisms are respected. Athena never bypasses them.

### 14.5 Assisted workflows (P1)
- Propose tasks from selected diagram elements, layout screens or requirements. Proposals are always reviewable.
- Propose diagrams, layouts and docs from natural language or repository context, using a user-configured AI provider or a connected agent.
- **Reverse-engineer (P1):** ask a connected agent to produce an architecture diagram or data model from the existing codebase as a proposal.
- Link tasks to GitHub issues, branches, commits and pull requests, read through the local Git CLI and user-configured `gh`.
- Optional launching of installed coding-agent CLIs with a task's context pack as an explicit user action. No built-in autonomous coding agent.

### 14.6 P2
- Architecture and code drift detection (§13).
- **Agents view.** A timeline of claims, runs, proposals and questions per agent, built from those records. It shows active claims with lease countdowns, scope collisions, blocked agents waiting on answers, and throughput (tasks reaching Review per agent per day). It is derived only and stores nothing new.
- **Team collaboration through Git.** Athena understands Markdown merge conflicts in `.athena/` files. When Git leaves conflict markers in a managed file, Athena offers a semantic 3-way merge using the conflict sides, and writes a clean file. Claims carry `by` and `host`, so teammates' agents are visible.

---

## 15. Storage contract (mandatory)

No SQLite, no proprietary persistent database, no browser storage for project records, no remote backend and no persistent application cache. All persistent project planning data, editor metadata, review threads, proposals, questions, run records, custom templates and project settings are Markdown files inside the project directory. Transient UI state, highlights, activity feeds, parsed indexes and caches may exist in RAM only. OS installation files and application binaries are outside the project-data contract.

### 15.1 Structure

```text
my-project/
  AGENTS.md                    # existing agent instructions; Athena adds only a marked section
  .athena/
    project.md                 # workspace identity, schema version
    settings.md                # preferences, board config, write policy, task rules, tokens
    diagrams/
      architecture.md
      auth-flow.md
    layouts/
      dashboard.md
      login.md
    tasks/
      implement-auth.md
      setup-database.md
    docs/
      PRD.md
      technical-spec.md
      decisions/
        adr-001-session-storage.md
    reviews/                   # comment threads, one file per target
      diagram-auth.md
    proposals/                 # agent/human proposals awaiting or after review
      prop-20261201-auth-plan/
        proposal.md
        files/diagrams/auth-flow.md
        files/tasks/add-lockout.md
    inbox/                     # agent questions and answers
      q-20261201-lockout-policy.md
    runs/                      # append-only agent run records
      2026-12-01-task-auth-01.md
    templates/
      dashboard.md
  src/
```

Files under `proposals/*/files/` are **not** live records. Indexes, the board and MCP reads ignore them except when showing their proposal.

### 15.2 Common rules
- UTF-8 Markdown, YAML frontmatter for metadata and fenced structured blocks (`athena-diagram`, `athena-layout`, `athena-model`) for visual models.
- Every managed file has `schema`, a stable `id` and a `type`. Element IDs are stable within a file. References use IDs. Paths are only navigation aids.
- Deterministic key ordering, sparse ordering numbers (for example steps of 1000) and minimal unrelated rewrites keep Git diffs readable.
- The structured block is canonical. Any Mermaid or HTML preview is derived and clearly marked as generated, for example a generated Mermaid block so GitHub can render the diagram. Two conflicting representations are never maintained independently.
- Ordinary Markdown notes, unknown metadata and unmanaged content are kept during edits.
- Exact schema definitions and migrations belong in the technical specification.

### 15.3 Examples

**Task**
```markdown
---
schema: 1
id: task-auth
type: task
title: Implement authentication
status: in-progress
priority: high
order: 1000
milestone: m1-mvp
depends_on: [task-db]
links: [diagram-auth#valid, layout-login, doc-prd#req-login]
scope:
  paths: [src/auth/**, tests/auth/**]
claim: {by: "agent:claude-code", session: s-a3f9, since: 2026-12-01T10:14:00Z, expires: 2026-12-01T12:14:00Z}
verify:
  - npm test -- auth
---

## Requirements
Implement login and session handling.

## Checklist
- [x] Define database schema
- [ ] Implement login endpoint
- [ ] Add authentication tests

## Acceptance criteria
- Valid credentials create a session.
- Invalid credentials return a 401 with a generic message.

## Implementation notes
<!-- agents append here -->
```

**Diagram** (canonical block, optional generated preview)
````markdown
---
schema: 1
id: diagram-auth
type: diagram
kind: flowchart
title: Authentication flow
---

```athena-diagram
version: 1
direction: TB
nodes:
  - {id: login, type: process, text: User login}
  - {id: valid, type: decision, text: Valid credentials?}
  - {id: session, type: process, text: Create session, links: [task-auth]}
  - {id: error, type: process, text: Return error}
edges:
  - {id: e1, from: login, to: valid}
  - {id: e2, from: valid, to: session, label: "Yes"}
  - {id: e3, from: valid, to: error, label: "No"}
overrides:
  - {id: error, pinned: true, x: 420, y: 260}
```
````

**Layout**
````markdown
---
schema: 1
id: layout-dashboard
type: layout
title: Dashboard
---

```athena-layout
version: 1
frame: {width: 1440, height: 900}
root:
  id: root
  type: container
  direction: column
  children:
    - {id: nav, type: navbar, label: Navigation}
    - id: body
      type: container
      direction: row
      children:
        - {id: sidebar, type: sidebar, width: 240}
        - id: main
          type: container
          grow: 1
          direction: column
          states: [default, loading, empty]
```
````

**Proposal**
```markdown
---
schema: 1
id: prop-20261201-auth-plan
type: proposal
title: Add account lockout to auth flow
author: "agent:claude-code"
status: open            # open | accepted | partial | rejected | superseded
created: 2026-12-01T10:02:00Z
targets:
  - {file: diagrams/auth-flow.md, id: diagram-auth, base: "sha256:ab12…"}
  - {file: tasks/add-lockout.md, id: task-lockout, base: null}   # new file
---

## Summary
Adds a lockout check after 5 failed attempts and a task to implement it.

## Rationale
Answers q-20261201-lockout-policy.

## Review outcome
<!-- written by the app on accept/reject, per element -->
```

**Review thread**
```markdown
---
schema: 1
id: review-diagram-auth
type: review
target: diagram-auth
---

## thread-01
anchor: diagram-auth#valid
status: open

- **human** (2026-12-01T10:20Z): Lockout after repeated failures should branch from here.
- **agent:claude-code** (2026-12-01T10:22Z): Proposed in prop-20261201-auth-plan.
```

**Question**
```markdown
---
schema: 1
id: q-20261201-lockout-policy
type: question
author: "agent:claude-code"
blocking: true
refs: [diagram-auth#valid, task-auth]
options: ["Lock after 5 attempts for 15 min", "Exponential backoff", "No lockout"]
status: answered
---

## Question
How should repeated failed logins be handled?

## Answer
Lock after 5 attempts for 15 min.
```

**Run record**
```markdown
---
schema: 1
id: run-2026-12-01-task-auth-01
type: run
task: task-auth
agent: "agent:claude-code"
started: 2026-12-01T10:14:00Z
ended: 2026-12-01T10:51:00Z
branch: feat/auth
outcome: ready-for-review     # ready-for-review | blocked | failed | partial
verify:
  - {step: npm test -- auth, result: passed}
files_changed: [src/auth/login.ts, src/auth/session.ts, tests/auth/login.test.ts]
---

## Summary
Implemented login endpoint and session creation; lockout deferred to task-lockout.

## Notes for reviewer
Session TTL hard-coded to 24h — see thread-02.
```

### 15.4 Filesystem behaviour
- Watch project Markdown files for changes, additions, renames and deletions. Debounce events and suppress self-generated ones.
- Validate structure and references before writes. Use atomic replacement and content hash checks so external changes are never overwritten silently. Every MCP and CLI write carries the base hash it read.
- For simultaneous edits, offer reload, a semantic merge where the model allows it, or keeping both versions. Conflict copies stay as Markdown inside the project folder.
- Respect existing Git repositories. Never commit, push, create branches automatically or overwrite `AGENTS.md`/`CLAUDE.md` outside the marked section.
- In-memory search, reference and backlink indexes are rebuilt when a project opens.
- Enforce project-root boundaries, including resolved symlinks. Sanitise rendered Markdown and validate all inputs, including content written by agents.

---

## 16. Non-functional requirements

- Core editing, browsing, templates, task tracking, proposals and MCP work offline.
- Proposed performance targets on a typical developer laptop (these are targets that need benchmarking, not measured results):
  - Warm workspace opening within 2 s for 1,000 planning files.
  - Local input feedback under 100 ms.
  - Interactive graph editing for at least 200 nodes, with layout running off the UI thread.
  - An external or agent edit reflected in the UI within 1 s.
  - A proposal diff rendered within 500 ms for a 100-element model.
- Reliable recovery from malformed external files, interrupted writes, permission errors and partial agent writes. A malformed file never blocks the rest of the workspace.
- Keyboard navigation, visible focus indicators, accessible labels, readable contrast and a scalable UI.
- Windows and macOS support, with path handling normalised across platforms.
- No telemetry and no external transfer of project contents by default. Optional AI providers need explicit configuration and consent, and the UI shows what context is sent.

## 17. Suggested implementation stack

- Tauri v2, React, TypeScript and Vite for the desktop shell and UI.
- **shadcn/ui (Radix base) on Tailwind CSS v4** for all generic UI components, plus lucide-react icons, cmdk (command palette), Sonner (toasts), TanStack Table and react-resizable-panels. No hand-built generic components (technical-spec §14).
- React Flow with ELK.js for graph rendering and layout. Incremental layout, directional insertion and pinned nodes are implemented separately.
- A custom structured layout editor using CSS Flexbox and Grid.
- dnd-kit for the Kanban board and sortable component trees.
- CodeMirror 6 for Markdown source, with sanitised Markdown rendering and Mermaid preview.
- Zustand for transient UI state. Rust filesystem operations and `notify` for file watching.
- **One shared core library** for schema parsing, validation, semantic diff/merge, reference resolution and write policy, used by the desktop app, CLI and MCP server. This is the most important architectural constraint, because divergent validation would break the trust model.
- MCP server as a separate binary or sidecar that can run without the desktop app.
- No database or hosted backend.

These are proposed choices. Compatibility, incremental-layout stability, semantic merge, packaging and concurrent filesystem writes need validation during implementation.

## 18. Delivery sequence

All steps are in the 1.0 release scope. The order is the build order. It puts the **agent loop** first because everything else depends on it.

1. **Foundation:** workspace shell, file schemas, shared core library, filesystem layer, validation, external-change handling and conflict rules.
2. **Agent loop thin slice:** tasks and board (with the Ready gate and claims), docs editor, CLI/MCP read and task operations, context packs, run records, project starter kit and `AGENTS.md`/`CLAUDE.md` integration. *Exit test:* an agent completes `next_task → claim → context → record_run → Review` with no copy-paste.
3. **Diagram editor:** flowchart, architecture and mind map; directional creation, automatic sizing, stable incremental layout, source view, templates, anchors and copy reference.
4. **Collaboration:** proposals with semantic visual diff and per-element accept, review threads, questions inbox, attention inbox and review mode, `create_plan`.
5. **Layout editor:** nested containers, directional insertion, split, component palette, templates and responsive preview, all participating in proposals and diffs.
6. **Depth (P1):** data model, sequence and state diagrams, component states, screen flow map, scopes and collision warnings, traceability and coverage, live activity, deep links, `focus`/`highlight`, integration kit helpers, plan import, design tokens, assisted workflows, GitHub linking and agent CLI launch.
7. **Advanced (P2):** API contracts, drift detection, verification runs, Agents view and Git conflict merge.
8. **Hardening:** Windows/macOS packaging, performance benchmarks, recovery and fault-injection tests, accessibility audit and usability polish.

## 19. 1.0 exclusions

Cloud sync, accounts and authentication, team billing, real-time collaboration, proprietary binary project formats, full Figma-style visual design, production code generation guarantees, a built-in autonomous coding agent, automatic Git commits and branches, elaborate analytics dashboards and unrestricted terminal automation.

## 20. Success metrics and release gates

**Speed**
- Create a 20-node branching flow without manually positioning or resizing nodes.
- Create a template-based multi-section dashboard wireframe in under one minute in a usability test.
- Create, link and update a task in fewer than five ordinary interactions.
- Go from a one-paragraph idea to an approved plan of at least 5 linked tasks and one diagram, with agent help, in under 10 minutes.

**Control**
- Review and partially accept an agent proposal of up to 10 changes in under 2 minutes.
- Zero silent overwrites in concurrency tests with the human, two agents and the CLI writing at the same time.
- With the default policy, no agent can move a task to Ready or change a protected document without human acceptance.

**Communication**
- A copied element reference lets an agent retrieve the exact element on the first MCP call.
- An agent question reaches the inbox, is answered and is read back by the agent with no context switch outside the app and the agent session.

**Integrity**
- Every supported visual model round-trips with no semantic data loss.
- External edits by agents update the visual workspace live.
- All persistent planning data is stored only as Markdown under the selected project root.
- The core editors work offline, and the project stays readable and editable without the app.

## 21. Risks and open decisions

| Item | Notes |
|---|---|
| **Product name** | Confirmed: **Athena**. "Lumi" in early mockups was a placeholder. |
| **Semantic merge complexity** | Per-element accept needs reliable diff/merge for diagrams and layouts. Mitigation: element-level IDs everywhere, with whole-file accept as a fallback. |
| **Layout stability** | ELK does not guarantee mental-map stability. Incremental layout may need constraint seeding from previous positions. Needs early prototyping. |
| **MCP client variability** | Long-running calls (`wait_for_answer`) and identity passing differ between clients. Non-blocking polling is always available. |
| **Git noise** | Claims, order changes and run records add commits. Options: sparse ordering, a separate `runs/` folder, and a documented `.gitignore` choice for `runs/` and closed proposals (still Markdown, the user's decision). |
| **File growth** | Large diagrams or many proposals inflate the repository. Prune and archive actions are needed, and must be user-triggered. |
| **Schema grammar, shortcut mappings, supported agent CLI versions, final styling** | To be confirmed during design and implementation. |

The PRD describes intended behaviour. The mockups are visual concepts, not a working prototype.
