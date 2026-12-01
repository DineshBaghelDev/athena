# Agentic Coding Planner — Product Requirements Document

**Version:** 1.0 | **Platform:** Windows and macOS | **Status:** Proposed

## 1. Product overview

A local-first desktop workspace for planning software projects and coordinating AI coding agents. It combines structured diagrams, rapid UI wireframes, task management and Markdown documentation. Every persistent project record lives in a Markdown file inside the project folder. The application is a visual interface over those files; agents can read and edit them independently.

## 2. Problem and objectives

Conventional drawing tools require manual placement, sizing and connector management. General project management tools separate planning from implementation context. The product should reduce planning friction, make project intent machine-readable and keep implementation tasks linked to their originating requirements.

Primary objectives:
- Create diagrams approximately as quickly as writing structured notes.
- Build wireframes using templates and automatic layout instead of drawing rectangles.
- Track implementation through tasks, dependencies and acceptance criteria.
- Preserve readable, Git-friendly project context for Claude Code, Codex and other agents.
- Operate offline without accounts, databases or mandatory AI services.

## 3. Desktop workspace and UI

The reference UI uses a compact desktop shell with a collapsible project explorer on the left, editor tabs and four primary workspace tabs across the top, a central editing area and a collapsible contextual inspector on the right. A bottom status bar shows the active file, save status and Git branch when available. Use neutral colors, sans-serif typography, restrained blue accents, compact controls and light/dark themes. Avoid oversized headings, decorative dashboards and permanently visible inspectors.

### Project management (P0)
- Open an existing local project folder or initialize a new one.
- Create, rename, duplicate, move and delete planning pages and folders, with confirmation for destructive operations.
- Navigate Diagrams, Layouts, Tasks and Docs; open multiple files in tabs.
- Search across project files, titles, tags and identifiers; command palette (Ctrl/Cmd+K).
- Autosave, per-editor undo/redo, keyboard shortcuts and external-change notifications.
- Switch between open projects; discover projects from their folders. Keep persistent project settings in their respective Markdown files.
- Import Markdown and export the selected document or diagram; optional image/SVG export is user-directed and does not become application storage.

## 4. Diagram editor (P0)

### Creation and interaction
- Add a starting node through a quick-add menu or keyboard shortcut.
- Selected nodes display directional + controls above, below, left and right. Clicking one creates a connected node and focuses its text immediately. Confirming text sizes the node and arranges the affected graph automatically.
- Enter creates a sibling and Tab creates a child in the current flow direction; shortcuts are configurable per project.
- Support process, start/end, decision, input/output, database, subprocess and note nodes.
- Add branches, labeled edges and multiple incoming/outgoing connections; insert a node into an existing edge without losing its logical relationship.
- Resize nodes based on content with sensible minimum/maximum widths and text wrapping; allow explicit overrides.
- Automatically arrange nodes, maintain spacing, minimize overlaps and route connectors; support left-to-right and top-to-bottom graphs.
- Preserve manual node positioning when pinned; allow resetting to automatic layout. Support cycles and disconnected components.
- Drag nodes, multi-select, copy/paste, duplicate, delete, zoom, pan and fit-to-view.
- Group subprocesses, collapse groups and link nodes to other pages, tasks or documents.
- Paste indented outlines or supported Mermaid flowcharts to generate editable graphs; display diagnostics for unsupported syntax.
- Provide editable source view and visual view for the same document.

### Templates
System architecture, API request flow, authentication, user journey, decision tree, state machine, agent workflow and mind map. Instantiate templates with new stable IDs and allow users to save their own templates.

### Acceptance criteria
A user can create a branching 20-node diagram without manually positioning or resizing nodes; inserting a node preserves the graph's intended connectivity. Reopening the Markdown file reconstructs all supported nodes, edges, groups and layout overrides. Invalid source changes never silently destroy the previous valid graph.

## 5. Layout and wireframe editor (P0)

### Creation and interaction
- Create desktop, tablet and mobile frames with editable viewport sizes.
- Select a complete layout template or begin with an empty frame.
- Directional + controls add sibling sections. Split creates a horizontal or vertical container while preserving existing content.
- Nest, wrap, unwrap, reorder, duplicate and delete containers and components.
- Automatic flexbox/grid arrangement with configurable gap, padding, alignment, wrapping, grow/shrink, grid columns and width/height ratios.
- Resize proportions with handles; adjacent sections adapt within the parent layout constraints.
- Component library: navbar, sidebar, header, footer, text, button, input, select, checkbox, search, card, list, table, tabs, modal, image placeholder, chart placeholder and divider.
- Inline labels, content placeholders, interaction notes and component descriptions.
- Repeat a component into rows, columns or grids; batch edit repeated items where practical.
- Responsive preview, frame navigation and links between screens to represent user journeys.
- Component tree, contextual toolbar and collapsible inspector; no manual coordinate placement required for ordinary layouts.
- Export structured layout data or generated HTML/CSS as an explicit action; generated code is a starting point, not a production implementation guarantee.

### Layout templates
Dashboard, sidebar application, landing page, split-screen editor, chat interface, Kanban board, authentication, settings, list/detail, mobile application and blank frame. Templates are editable and can be saved as Markdown in the project.

### Acceptance criteria
A user can create a dashboard from a template, split its content region, add a card grid and switch to a mobile preview without drawing individual rectangles. Nested structure, labels, sizing rules and links survive a save/reopen round trip.

## 6. Tasks and Kanban (P0)

- Default columns: Backlog, To Do, In Progress, Review, Done. Allow custom statuses and column ordering.
- Quick-create tasks inline; drag between columns and reorder within columns.
- Task title, stable ID, description, status, priority, labels, due date, optional assignee, milestone and checklist.
- Dependencies, blocked state and linked diagram nodes, wireframes, docs and repository paths.
- Requirements, implementation notes and explicit acceptance criteria in each task body.
- Board and list views; dependency view after the core board is stable.
- Search, filter by status/priority/tag/assignee and sort.
- Show task counts and completion progress; distinguish completed checklist items from completed tasks.
- Generate a copyable task brief with links and acceptance criteria for coding agents.
- Validate dependency references and flag cycles; do not silently mark dependent work complete.

### Acceptance criteria
Dragging a task changes its Markdown status and order metadata. An external agent edit appears in the board without restart. Completing a checklist does not automatically mark the task done unless explicitly configured. Missing or invalid dependencies are surfaced.

## 7. Documentation (P0)

- Markdown source editing, rendered preview and optional split view.
- Headings, tables, lists, checklists, code blocks, links and Mermaid preview.
- Document outline, search within document and syntax highlighting.
- Templates for PRD, technical specification, architecture decision record, implementation plan and testing plan.
- Link to diagrams, layouts, tasks and repository files using relative references; show backlinks and broken links.
- Store textual content and structured embeds in Markdown. Use repository-relative references for existing images; do not maintain a separate binary asset store. Persistent inline images, if supported, must be encoded within Markdown; large binary attachments are out of scope for the MVP.

## 8. Storage contract (mandatory)

No SQLite, proprietary persistent database, browser storage for project records, remote backend or persistent application cache. All persistent project planning data, editor metadata, custom templates and project settings are Markdown files inside the project directory. Transient UI state, parsed indexes and caches may exist in RAM. OS installation files and application binaries are outside the project-data contract.

Recommended structure:

```text
my-project/
  AGENTS.md                  # existing agent instructions, optional integration
  .planner/
    project.md               # workspace identity and schema version
    settings.md              # project preferences, board configuration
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
    templates/
      dashboard.md
  src/
```

### File schemas

Use UTF-8 Markdown, YAML frontmatter for metadata and fenced structured blocks for complex visual models. Each managed file includes a schema version, stable ID and type. Use stable IDs for references; relative file paths are human-readable navigation aids. Keep deterministic ordering and minimize unrelated rewrites to make Git diffs readable.

Task example:

```markdown
---
schema: 1
id: task-auth
type: task
title: Implement authentication
status: in-progress
priority: high
order: 1000
depends_on: [task-db]
links: [diagram-auth, layout-login]
---

## Requirements
Implement login and session handling.

## Checklist
- [x] Define database schema
- [ ] Implement login endpoint
- [ ] Add authentication tests

## Acceptance criteria
Valid credentials create a session; invalid credentials return an appropriate error.
```

Diagram example (canonical structured block, with optional generated Mermaid preview):

````markdown
---
schema: 1
id: diagram-auth
type: diagram
title: Authentication flow
---

```planner-diagram
version: 1
direction: TB
nodes:
  - {id: login, type: process, text: User login}
  - {id: valid, type: decision, text: Valid credentials?}
  - {id: session, type: process, text: Create session}
  - {id: error, type: process, text: Return error}
edges:
  - {id: e1, from: login, to: valid}
  - {id: e2, from: valid, to: session, label: Yes}
  - {id: e3, from: valid, to: error, label: No}
```
````

Layout example:

````markdown
---
schema: 1
id: layout-dashboard
type: layout
title: Dashboard
---

```planner-layout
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
        - {id: main, type: container, grow: 1, direction: column}
```
````

The structured block is canonical; any Mermaid or HTML preview is derived. Do not independently maintain two conflicting graph representations. Preserve ordinary Markdown notes, unknown metadata and unmanaged content during edits. Exact schema definitions and migrations belong in the technical specification.

### Filesystem behavior
- Watch project Markdown files for changes, additions, renames and deletions; debounce and suppress self-generated events.
- Validate structure and references before writes. Use atomic replacement and content revision/hash checks to prevent overwriting external changes silently.
- On simultaneous edits, offer reload, merge or preserve both versions; conflict copies remain Markdown inside the project folder.
- Respect existing Git repositories; do not automatically commit, push or overwrite AGENTS.md.
- In-memory search and reference indexes rebuilt when opening a project.
- Enforce project-root boundaries, including resolved symlinks; sanitize rendered Markdown and validate inputs.

## 9. Agent integration

### P0: read/write context
- Document the Markdown contract so agents can operate directly on files.
- Provide a CLI and MCP server with project-scoped operations: list/read documents, search context, list/read/create/update tasks, list/read/update diagrams and layouts, validate workspace, resolve references.
- Support task brief generation containing only relevant project context and source references.
- Allow users to generate or update an explicitly marked planner section in AGENTS.md without replacing existing instructions.
- Mutations must share the desktop application's validation and conflict rules. Limit agent access to the selected project; no arbitrary shell execution through planner tools.

### P1: assisted workflows
- Propose tasks from selected diagrams or requirements, subject to user review.
- Propose diagrams, layouts and documentation from natural language or repository context.
- Link tasks to GitHub issues, branches, commits and pull requests.
- Record agent run references, implementation notes and progress as Markdown metadata or task content.
- Optional integration with installed coding-agent CLIs; respect their permission and approval mechanisms. No built-in autonomous coding agent required.

### P2
- Architecture/code discrepancy detection with evidence and review.
- Advanced execution coordination across agents and optional collaboration, only if compatible with the Markdown-only storage constraint.

## 10. Non-functional requirements

- Offline core editing, browsing, templates and task tracking.
- Proposed performance targets on a typical developer laptop: warm workspace opening within 2 seconds for 1,000 planning files; immediate local input feedback (target under 100 ms); interactive graph editing for at least 200 nodes, with expensive layout work moved off the UI thread where practical. These are targets requiring benchmarking, not measured results.
- Reliable recovery from malformed external files, interrupted writes and filesystem permission errors.
- Keyboard navigation, visible focus indicators, accessible labels, readable contrast and scalable UI.
- Windows and macOS support; normalize path handling across platforms.
- No telemetry or external transfer of project contents by default. Optional AI providers require explicit configuration and consent.

## 11. Suggested implementation stack

- Tauri v2, React, TypeScript and Vite for desktop shell and UI.
- React Flow with ELK.js for graph rendering and automatic layout; implement directional insertion and pinned-node behavior separately.
- Custom structured layout editor using CSS Flexbox/Grid.
- dnd-kit for Kanban and sortable component trees.
- CodeMirror 6 for Markdown source; sanitized Markdown rendering and Mermaid preview.
- Zustand for transient UI state; Rust filesystem operations and notify for file watching.
- YAML/Markdown parsers and shared schema validation for desktop, CLI and MCP.
- No database or hosted backend.

These are proposed technology choices; compatibility, automatic-layout edge cases, packaging and concurrent filesystem writes require implementation validation.

## 12. MVP delivery sequence

1. Workspace shell, file schemas, filesystem layer, validation and external-change handling.
2. Diagram editor: directional creation, automatic sizing/layout, branches, source view and templates.
3. Layout editor: nested containers, directional insertion, split, component palette, templates and responsive preview.
4. Kanban, Markdown editor, links and search.
5. CLI/MCP operations, task briefs, keyboard shortcuts and integration tests.
6. Windows/macOS packaging, performance tests, recovery tests and usability polish.

## 13. MVP exclusions

Cloud sync, authentication, team billing, real-time collaboration, proprietary binary project formats, full Figma-style visual design, production code generation guarantees, built-in AI coding agent, elaborate analytics dashboards and unrestricted terminal automation.

## 14. Success metrics and release gates

- Create a 20-node branching flow without manually positioning or resizing nodes.
- Create a template-based multi-section dashboard wireframe in under one minute in a usability test.
- Create, link and update a task in fewer than five ordinary interactions.
- Round-trip every supported visual model without semantic data loss.
- Verify that external edits by an agent update the visual workspace and that concurrent edits do not silently overwrite data.
- Verify all persistent project planning data is stored exclusively in Markdown under the selected project root.
- Verify the four core editors work offline and that a project remains readable without the app.

## 15. Open decisions

Product name is unconfirmed; the UI mockups used Lumi as an illustrative label. Final styling, exact shortcut mappings, schema grammar and supported agent CLI versions require confirmation during design and implementation. The PRD specifies intended behavior; the mockups are visual concepts, not a functioning prototype.
