# Technical specification

Status: draft v0.2 (pre-implementation, full 1.0 scope). This document defines the on-disk contract, the protocols and the agent APIs. The product behaviour it implements is in [PRD.md](PRD.md), and the code structure is in [architecture.md](architecture.md). Schema version: **1**.

The [live workspace](../README.md#open-athena) implements the proposal, claim, and verification loop with the shared Node filesystem adapter. A new workspace starts with an empty diagram. Board drops persist sparse task order with the same readiness and verification checks as the task controls. Human canvas edits update the managed diagram block. A connector dropped on open canvas saves the new node's type, label, pinned position, and edge in a single write. Dropping on an existing box saves only an edge. An explicitly drawn edge records its preferred sides in `athenaPorts: {from, to}` without recalculating automatic box ranks. Direct drops reject self-connections and duplicate edges in the same direction. Connected nodes retain a relative placement hint in `meta`. Automatic positions avoid reserved and pinned nodes. The browser keeps up to 20 edits per diagram in session memory. Undo and redo compare the current hash and replace only the managed block. Agent changes appear in the workspace when review is needed. Whole-diagram review supports one existing target at a time and refuses an outdated proposal. The native adapter, per-element merge, and full production interface remain listed below.

Normative words: **must**, **should** and **may**.

---

## 1. Workspace layout

```text
<project-root>/
  AGENTS.md, CLAUDE.md          # optional; Athena edits only its marked section (§9.4)
  .athena/
    project.md                  # required; marks the folder as an Athena workspace
    settings.md                 # optional; defaults apply when missing
    diagrams/  layouts/  tasks/  docs/  templates/
    reviews/                    # one file per reviewed target
    proposals/<proposal-id>/    # proposal.md + files/ + base/
    inbox/                      # questions
    runs/                       # run records (append-only)
```

- Discovery: a folder is an Athena workspace if `.athena/project.md` exists and parses with `type: project`.
- Users may create subfolders inside each type folder. Type is decided by frontmatter `type`, not by folder. Folders are only a convention for new files.
- **Indexed:** every `*.md` under `.athena/` except files under `proposals/*/files/` and `proposals/*/base/` (those are proposal payloads) and files whose name starts with `.` (temp files).
- **Not indexed for records, but readable as link targets:** repository files outside `.athena/`.

## 2. Common file format

### 2.1 Encoding
- UTF-8. A BOM is tolerated on read and kept on write. Line endings are detected per file and kept. New files use LF.
- Frontmatter is YAML 1.2 between `---` lines at the start of the file.

### 2.2 Common frontmatter
| Key | Type | Required | Notes |
|---|---|---|---|
| `schema` | int | yes | File-format version. Currently `1`. |
| `id` | DocId | yes | Unique across the workspace. Stable across renames. |
| `type` | enum | yes | `project`, `settings`, `diagram`, `layout`, `task`, `doc`, `proposal`, `review`, `question`, `run`, `template`. |
| `title` | string | yes, except `review` | |
| `tags` | string[] | no | |
| `protected` | bool | no | Agent writes require a proposal (§7). |

Unknown keys **must** be kept on every write. Athena never adds `created`/`updated` timestamps on save, because Git already records them.

### 2.3 Identifiers
```
DocId     = [a-z0-9][a-z0-9-]{0,79}
ElementId = [A-Za-z0-9][A-Za-z0-9_-]{0,63}
```
- Recommended DocId prefixes: `task-`, `diagram-`, `layout-`, `doc-`, `prop-`, `q-`, `run-`, `review-`, `tpl-`. They are not required.
- IDs are generated from a slug of the title, with a `-2` or `-3` suffix on collision. Template instantiation generates fresh element IDs.
- Duplicate DocIds are a **validation error**. Both files are shown in the inbox and only the lexicographically first path is indexed.

### 2.4 Managed blocks
Complex models live in fenced code blocks whose info string starts with `athena-`:

| Info string | Used in | Model |
|---|---|---|
| `athena-diagram` | diagram | §4.1 |
| `athena-layout` | layout | §4.2 |
| `athena-model` | diagram (`kind: data-model`) | §4.3 |
| `athena-sequence` | diagram (`kind: sequence`, P1) | §4.3 |
| `athena-generated` | any | derived preview. Never parsed as source and fully regenerated. |

- Each document has exactly one canonical model block. Text outside managed blocks is free Markdown and is always kept.
- A generated preview, such as Mermaid for GitHub, sits in a block that begins with ```` ```mermaid ```` and is preceded by the comment `<!-- athena:generated from=<block> -->`. Athena replaces only that block.

## 3. Parsing and serialisation

### 3.1 Segmenting
`parse(text) → { frontmatter: YamlDoc, segments: Segment[], diagnostics }`. A segment is one of `frontmatter`, `managed-block`, `generated-block`, `section(heading)` or `prose`, and each carries `[start, end)` offsets into the original text.

### 3.2 Libraries
- YAML: `yaml` (eemeli) Document API, so comments, key order and quoting survive edits.
- Markdown structure: `unified` + `remark-parse` + `remark-gfm`, used **only** to locate offsets (headings, list items, fences). Markdown is never re-stringified with remark.

### 3.3 Model validation
zod v4 schemas per type and per block. Validation produces diagnostics `{severity, code, message, ref?, range?}`. If a managed block fails validation, the document keeps its **last valid model** in memory and is marked `invalid` (PRD §7.4). The file is never auto-repaired.

### 3.4 Canonical emission of managed blocks
- Keys follow the schema-declared order and unknown keys go last, in their original order.
- Collections are emitted one element per line in YAML flow style (`- {id: a, type: process, text: User login}`) when the element fits within 120 columns. Otherwise block style is used.
- Collection order is model order. New elements are appended at the end, or after their anchor sibling for layout children. Athena never sorts by ID.
- Strings are quoted only when YAML requires it, or when the value is `Yes`, `No`, `On` or `Off` (YAML 1.1 hazard).

### 3.5 Surgical edits
`planEdit(original, change) → Splice[]` with `Splice = {start, end, text}`.

| Change | Splice target |
|---|---|
| Frontmatter key set or delete | That key's node range in the YAML document. A new key is appended before the closing `---`. |
| Managed model change | The whole managed block body. It is re-emitted canonically, so element-level diffs stay small because of §3.4. |
| Checklist toggle | The `[ ]`/`[x]` characters of that list item only. |
| Section append (notes) | The end of the named section, which is created at the end of the file if missing. |
| Generated preview | The generated block only. |

**Invariant (property-tested):** `apply(original, planEdit(original, noop)) === original`, and bytes outside the splice ranges are unchanged.

## 4. Models

### 4.1 Diagram (`athena-diagram`)
```yaml
version: 1
kind: flowchart            # flowchart | architecture | mindmap | state | sequence | data-model
direction: TB              # TB | LR  (mindmap: radial | TB | LR)
nodes:
  - {id: login, type: process, text: User login}
  - {id: api, type: service, text: Auth API, group: backend, paths: ["services/auth/**"], links: [task-auth]}
edges:
  - {id: e1, from: login, to: api, label: "POST /login", protocol: http}
groups:
  - {id: backend, label: Backend, level: container, collapsed: false, parent: null}
overrides:
  - {id: api, pinned: true, x: 420, y: 260}     # manual position
  - {id: login, width: 220}                     # manual size
```
- **Node types by kind**
  - flowchart: `process`, `start`, `end`, `decision`, `io`, `database`, `subprocess`, `note`
  - architecture: `client`, `service`, `function`, `database`, `cache`, `queue`, `storage`, `external`, `actor`, `note`
  - mindmap: `topic`
  - state: `state`, `initial`, `final`, `choice`
- **Node fields:** `id`, `type`, `text`, `group?`, `links?: Ref[]`, `paths?: glob[]`, `note?`, `meta?` (free map, kept as-is).
- **Edge fields:** `id`, `from`, `to`, `label?`, `protocol?` (architecture), `event?`/`guard?` (state), `meta?`. Multiple edges between the same pair are allowed.
- **Group fields:** `id`, `label`, `parent?`, `collapsed?`, `level?` (architecture: `context | container | component`).
- **Layout is not stored** except as `overrides`. Automatic positions are a deterministic function of the model (§8.1).
- **Validation**
  - Edge endpoints must exist.
  - Group parent chains must be acyclic.
  - Override IDs must exist (a warning, then they are pruned on the next write).
  - Duplicate element IDs are an error.

### 4.2 Layout (`athena-layout`)
```yaml
version: 1
viewports: {desktop: 1440x900, tablet: 834x1112, mobile: 390x844}
root:
  id: root
  type: container
  direction: column            # row | column | grid
  gap: 16
  padding: 0
  children:
    - {id: nav, type: navbar, label: Navigation}
    - id: body
      type: container
      direction: row
      children:
        - {id: sidebar, type: sidebar, width: 240, responsive: {mobile: {hidden: true}}}
        - id: main
          type: container
          direction: grid
          columns: 3
          grow: 1
          states: [default, loading, empty]
          children:
            - {id: card, type: card, label: "Metric", repeat: {count: 6}, note: "Click opens detail", navigate: layout-detail}
```
- **Container fields:** `direction`, `gap`, `padding`, `align`, `justify`, `wrap`, `columns` (grid), `ratio` (child sizing, for example `[1, 2]`).
- **Sizing fields (any node):** `width`/`height` (px | `%` | `auto`), `grow`, `shrink`, `min`/`max`.
- **Content fields:** `label`, `placeholder`, `note` (interaction note), `description`, `navigate` (a target layout DocId, which forms the screen flow edges), `repeat {count, mode: list|grid}`, `states` (P1), `responsive {<viewport>: partial overrides}`.
- **Component types:** the PRD §8.1 list. Unknown types render as a labelled box with a warning, never as an error.
- **Mapping to CSS:** `direction: row|column` → flex. `grid` → CSS grid with `columns`. `gap`/`padding` → px. `grow`/`shrink` → flex. This mapping is shared by the renderer and the HTML/CSS export.

The current local editor writes `label`, `placeholder`, `note`, `navigate`, `direction`, `columns`, `gap`, `padding`, `width`, `height`, `repeat`, and `states`. Edge and corner handles write pixel dimensions and stop positive `grow` for width edits in the targeted projection. Mobile and tablet sizing writes only the chosen viewport's overrides. Empty viewport dimensions inherit base dimensions. The remaining sizing, alignment, and export features are part of the wider 1.0 design. A screen links its brief with a `doc` ID in frontmatter `links`.

Grids use the configured column count as a maximum and create tracks for visible children. Pixel widths can adjust the associated grid tracks. Sidebar tracks reserve a readable width when space allows, and navigation labels stay on one line. When preferred widths exceed the frame, tracks share available space and the resize indicator displays the rendered dimensions. Resizing participates in normal stack, row, and grid flow. Explicit Preview supports local form interaction and linked screen navigation at the selected viewport.

Canvas drops save a single hash-guarded edit. Sections, sidebars, and navigation bars can receive children. A drop identifies the parent and optionally a child to insert before. With no anchor, the block goes at the end of the parent. Moving a block carries its ID, children, and YAML metadata. The screen frame stays in place, and a block cannot move into its own subtree.

Directional insertion places a chosen component before or after the anchor on the requested axis. When existing siblings need their current arrangement, the anchor and new component become siblings in a local row or stack. Properties preview as they are edited and save after a brief pause against the latest compatible layout hash.

The optional `alignY` field sets a block's vertical position. Stacks distribute available height with block-axis margins, rows align within a flex line, and grids align within the block's cell. The screen and sections expose a Height property for designs that need more space.

Removing a block with linked tasks requires confirmation of the affected task IDs and hashes. The write changes block links in those tasks to the screen ID and removes the subtree in the same transaction.

### 4.3 Data model (`athena-model`, P1) and sequence (`athena-sequence`, P1)
```yaml
# athena-model
version: 1
entities:
  - id: user
    name: User
    fields:
      - {name: id, type: uuid, key: primary}
      - {name: email, type: string, unique: true}
      - {name: created_at, type: timestamp, default: now}
    indexes: [{fields: [email], unique: true}]
relations:
  - {id: r1, from: session, to: user, cardinality: "N:1", field: user_id}
```
```yaml
# athena-sequence
version: 1
participants: [{id: ui, label: Web UI, ref: diagram-arch#web}, {id: api, label: Auth API}]
messages:
  - {id: m1, from: ui, to: api, text: "POST /login"}
  - {id: m2, from: api, to: ui, text: "200 + cookie", return: true}
frames: [{id: f1, kind: alt, label: "invalid", covers: [m2]}]
```

### 4.4 Task
Frontmatter as in PRD §15.3. Fields and rules:

| Key | Type | Notes |
|---|---|---|
| `status` | status id | Must exist in `settings.board.statuses`. |
| `priority` | `urgent \| high \| medium \| low` | Default `medium`. |
| `order` | int | Sparse. New tasks get `max+1000` in their column. Inserting between two tasks uses the midpoint, and the column is renumbered (only changed files are written) when the gap is below 2. |
| `milestone`, `labels`, `due`, `assignee` | | `assignee` is a human name or `agent:<name>`. |
| `depends_on` | DocId[] | Must resolve to tasks. Cycles are an error. |
| `links` | Ref[] | |
| `scope` | `{paths?: glob[], branch?: string}` | |
| `claim` | `{by, session, since, expires}` | Written only by claim/release. |
| `verify` | string[] | Instructions only. Never executed in P0. |

- **Body sections** are recognised by heading text, case-insensitive: `Requirements`, `Checklist`, `Acceptance criteria`, `Implementation notes`. Checklist items are GFM task list items under `Checklist`. Acceptance criteria are list items, or the paragraph text if there is no list.
- **Blocked** is derived, not stored: any dependency not in a terminal status.
- **Quality gate** (moving into the gate status): title present, at least one acceptance criterion, all `depends_on` resolve and none are cyclic, plus the rules in `settings.task_rules`.

### 4.5 Settings (`.athena/settings.md` frontmatter)
```yaml
schema: 1
id: settings
type: settings
board:
  statuses:
    - {id: backlog, label: Backlog}
    - {id: ready, label: Ready, gate: true}
    - {id: in-progress, label: In Progress, claim: true}
    - {id: review, label: Review}
    - {id: done, label: Done, terminal: true}
  checklist_completes_task: false
task_rules: {require_scope: false, require_requirement_link: false}
claims: {lease_minutes: 120}
write_policy: {mode: guarded}       # guarded | autopilot | read-only  (§7)
context_pack: {token_budget: 6000}
notifications: {blocking_question: false, task_finished: false}
shortcuts: {}                       # action-id → accelerator
tokens: {}                          # P1 design tokens
```
Exactly one status has `gate: true`, at most one has `claim: true` (the status set on claim) and at least one has `terminal: true`.

### 4.6 Proposal
Folder `proposals/<prop-id>/`:
- `proposal.md`: frontmatter `{schema, id, type: proposal, title, author, status, created, targets[]}` and a free-text body (Summary, Rationale). The outcome is written by Athena into an `athena-review-outcome` managed block: `[{target, element, change, decision: accepted|rejected}]`.
- `files/<path relative to .athena>`: full proposed file contents. A new file has `base: null` in `targets`.
- `base/<same path>`: a copy of the target **as the proposer read it**, used for 3-way merge. `create_proposal` writes it automatically. Hand-made proposals without it fall back to a 2-way diff against current content.
- Each `targets[]` entry is `{file, id, base: "sha256:<hex>" | null, delete?: true}`.
- Status values: `open` → `accepted | partial | rejected | superseded`. Files in a closed proposal are never re-applied.

In the local app, one proposal targets one existing diagram or layout. A layout proposal can add `plan` to the manifest. Its tasks have `key`, `title`, `acceptance[]`, and optional `requirements`, `blocks[]`, `after[]`, and `paths[]`. `blocks` refer to block IDs in the proposed layout and `after` refers to other tasks in the plan by `key`. Approval checks the current layout and proposed file hashes together, applies the layout, and creates the planned work as Draft. The user queues the drafts separately. Tasks with unverified dependencies are ineligible for claims.

### 4.7 Review threads (`reviews/<target-id>.md`)
```markdown
---
schema: 1
id: review-diagram-auth
type: review
target: diagram-auth
---

## thread-01
<!-- athena: anchor=diagram-auth#valid status=open -->
- **human** (2026-12-01T10:20Z): Lockout should branch from here.
- **agent:claude-code** (2026-12-01T10:22Z): Proposed in prop-20261201-auth-plan.
  Continuation lines are indented two spaces.
```
`status` is `open`, `resolved` or `outdated`. Outdated is derived when the anchor no longer resolves, and is stored only when a human confirms it.

### 4.8 Question (`inbox/<q-id>.md`) and run record (`runs/<run-id>.md`)
Formats are as in PRD §15.3.
- **Question:** `status` is `open`, `answered` or `withdrawn`. `## Answer` is written by the human or the UI only.
- **Run record:** append-only. After `ended` is set, agents may not modify it. `outcome` is `ready-for-review`, `blocked`, `failed` or `partial`. `verify[]` entries are `{step, result: passed|failed|not-run, excerpt?}`.

## 5. References

```
Ref        = DocId [ "#" Anchor ]
Anchor     = ElementId | HeadingSlug
```
- **Resolution order for `#anchor`:** element ID in the managed model, then an explicit doc anchor `<!-- id: x -->` on a heading or list item, then a GitHub-style heading slug. Slug resolution produces a `fragile_ref` warning.
- **Where refs appear:** frontmatter `links`, `depends_on`, `target` and `refs`; node `links`; layout `navigate`; and in prose as `[[ref]]` or `[[ref|label]]`, or a Markdown link to `athena:ref`.
- **Repository paths:** relative Markdown links or `paths:` globs. They must stay inside the project root after resolution.
- **Backlinks:** computed in the index and never stored.
- **Copy-reference format** (clipboard): `` `diagram-auth#valid` — "Valid credentials?" (decision in Authentication flow) ``.
- **Deep link (P1):** `athena://open?root=<urlenc-abs-root>&ref=<ref>`.

## 6. Filesystem protocol

### 6.1 Content hash
`sha256` of the raw file bytes, written as `sha256:<hex>`. It is used for CAS, echo suppression and proposal bases.

### 6.2 Cross-process lock
- **Location:** `<os-temp>/athena/locks/<sha256(canonical-root)>.lock`, a directory.
- **Acquire:** `mkdir`, which is atomic on NTFS and APFS. Write `owner.json` `{pid, host, since}` inside it. Retry with jittered backoff for up to 2 s.
- **Stale lock:** older than 10 s and the owning pid is not alive → remove it and retry.
- **Scope:** one lock per project, held only for the critical section, typically under 20 ms.

### 6.3 Write (`writeFileCas(path, newText, expectedHash | null)`)
1. Enforce the root boundary: canonicalise the parent, and the path must stay under the canonical root. Refuse symlinked targets that resolve outside it.
2. Acquire the lock.
3. Read the current bytes. If `expectedHash` is not null and differs from the current hash, release the lock and return `stale_base{current}`. If `expectedHash` is null and the file exists, return `exists`.
4. Write `.<name>.athena-tmp-<rand>` in the same directory, then fsync.
5. Rename over the target. On Windows, retry the rename up to 5 times over about 250 ms on `EPERM`/`EBUSY` (AV and indexer handles).
6. Record `{path, hash}` in the echo-suppression set, then release the lock.

A plain external editor does not take the lock. That window is covered by the hash check at step 3 and by the watcher conflict path in §6.5.

### 6.4 Watching
- The app debounces events by 75 ms per path.
- For every event: read, hash, and drop the event if it matches a self-write recorded in the last 5 s.
- A rename is detected as delete plus create with the same `id` within the debounce window. It is an index move, not a delete.

### 6.5 Conflicts in the desktop app
- Each open document keeps `baseText` and `baseHash`, the last content read or written.
- **External change while the editor has no pending local edit:** reload and mark the changed elements.
- **External change while a local edit is pending or a write fails with `stale_base`:**
  - **Reload:** drop local changes.
  - **Merge:** semantic 3-way merge with base = `baseText`, ours = local and theirs = disk. Conflicting elements are shown for manual choice.
  - **Keep both:** write local content to `<name>.conflict-<yyyyMMdd-HHmmss>.md` with frontmatter `conflict_of: <id>` and `id: <id>-conflict-<stamp>`. Conflict files are indexed as inbox items, not as live records.

### 6.6 Malformed files
A file that fails to parse is indexed as `{id?: from regex, status: invalid, diagnostics}`. It shows in the explorer with an error badge and is never written by Athena until it parses again. Other files are unaffected.

## 7. Write policy

`evaluate(actor, operation, target, settings) → allow | proposal_required | denied`

- `actor` is `human` (desktop) or `agent:<name>` (MCP/CLI with `--agent`). The CLI without `--agent` counts as `human`.
- Humans are always allowed.
- `read-only` mode: every agent write is denied except `ask` and `reply_thread`.

| Operation (agent) | guarded (default) | autopilot |
|---|---|---|
| `task.create` in a non-gate, non-terminal status before the gate (Backlog) | allow | allow |
| `task.update` of status to anything other than the gate or terminal status | allow | allow |
| `task.update` of status **into the gate status** | proposal_required | allow |
| `task.update` of status to terminal | proposal_required | allow |
| `task.update` of checklist, notes section, assignee to self | allow | allow |
| `task.update` of acceptance criteria, requirements, depends_on, scope | proposal_required | allow |
| `task.claim` / `task.release` (own claim) | allow, only if status is gate | allow |
| `diagram.*`, `layout.*`, `doc.*` (create/update) | proposal_required | allow |
| any write to a `protected: true` file | proposal_required | proposal_required |
| `run.create`, `question.create`, `thread.reply` | allow | allow |
| `thread.resolve`, `question.answer`, `proposal.decide` | denied | denied |
| `settings.*`, `project.*` | denied | denied |

Refusals return machine-readable codes (§9.3).

## 8. Algorithms

### 8.1 Diagram layout
- ELK `layered` for flowchart, architecture and state; `mrtree`/`radial` for mindmaps. It runs in a Web Worker on desktop and in-process in `@athena/render`.
- **Determinism:** input nodes and edges are passed in model order with `elk.layered.considerModelOrder.strategy: NODES_AND_EDGES`. Pinned overrides are fixed positions. Groups map to ELK compound nodes.
- **Node sizing:** text is measured with the UI font, with width clamped to [120, 320] px. Text wraps and the height follows. Explicit `width` overrides apply.
- **Stability target:** PRD §7.4. If spike S2 fails, add optional persisted hints (`overrides` with `pinned: false`) written only on explicit "save arrangement".
- **Insert on edge:** replace edge `e(a→b)` with `e(a→n)` (keeps the original edge ID and label) plus a new `e'(n→b)`.

### 8.2 Semantic diff (per model kind)
- Elements are keyed by ID. Output is `added`, `removed` or `changed{fields}`, plus layout-specific `moved{oldParent, newParent, index}`.
- Tasks: field-level diff of frontmatter plus diffs of body sections.
- Docs: line diff of prose with heading-section granularity for per-element accept.

### 8.3 Three-way merge
For each element, ours = current and theirs = proposed, both against base.
- Changed in only one side → take that side.
- Both sides changed different fields → merge the fields.
- Both sides changed the same field to different values → **conflict**, shown for manual choice.
- Deleted on one side and changed on the other → conflict.
- Partial accept applies only the selected `theirs` deltas. An edge whose endpoint was rejected is automatically rejected, and the user is told.

### 8.4 `next_task(agent)`
Candidates are tasks in the gate status that are unclaimed, or whose claim has expired, with all dependencies in a terminal status. Sorted by:
1. priority
2. milestone order (settings, P1)
3. `order`
4. ID

Candidates whose `scope.paths` overlap an active claim's scope come back with `scope_conflict` warnings rather than being excluded. Overlap uses glob intersection, conservatively: two globs overlap if either's static prefix is a prefix of the other.

### 8.5 Context pack
- **Inputs:** task, token budget B (default 6000). Tokens are estimated as `ceil(chars / 3.5)`.
- **Assembly order, stopping at B:**
  1. Task brief: title, requirements, acceptance criteria, checklist, verify steps, scope.
  2. Linked elements rendered as compact text. For diagrams: the element plus its 1-hop neighbours and edge labels. For layouts: the linked subtree. For docs: the linked section.
  3. Summaries of dependency tasks plus their latest run summary.
  4. Open review threads on linked elements.
  5. Answered questions and decisions referencing any linked ref.
  6. Repository paths: list only, never file contents.
- Anything cut is listed in an `Excluded` section with its refs, so the agent can fetch it on demand.

The local app includes requirements, acceptance criteria, verification instructions, path scope, dependency status and latest run, and linked layout, diagram, and brief excerpts. It applies the configured estimate to excerpts and lists omitted refs. It keeps task instructions and reports when those alone exceed the estimate. The sources in items 4–5 require the planned review and question records.

## 9. Agent interfaces

### 9.1 MCP server
- Launched as `athena-mcp --root <path> [--agent <name>]`. Transport is stdio. Built on `@modelcontextprotocol/server` v2 with zod v4 schemas.
- All tools are project-scoped. All reads return the content `hash` so the agent can pass `base` on writes.

| Tool | Input | Output |
|---|---|---|
| `list_documents` | `{type?, query?, limit?}` | `[{id, type, title, path, status?}]` |
| `read_document` | `{id}` | `{id, type, path, hash, text, diagnostics}` |
| `read_element` | `{ref}` | `{ref, kind, data, excerpt, docHash}` |
| `search_context` | `{query, types?, limit?}` | ranked hits with refs and snippets |
| `resolve_reference` | `{ref}` | `{ok, path, kind, fragile?}` |
| `get_context_pack` | `{task, budget?}` | `{markdown}` with an `Excluded` section when applicable |
| `list_tasks` | `{status?, assignee?, milestone?}` | task summaries |
| `next_task` | `{}` | task summary plus warnings, or `null` |
| `claim_task` / `release_task` | `{task, base}` | updated task plus hash |
| `create_task` | `{title, body?, fields?}` | id, path, hash |
| `update_task` | `{task, base, patch}` | hash, or a policy refusal |
| `read_diagram` / `read_layout` | `{id}` | model (JSON) plus hash |
| `update_diagram` / `update_layout` | `{id, base, model}` | hash, or `proposal_required` |
| `render_preview` | `{id, format: svg\|png}` | image (P1 for png) |
| `create_proposal` | `{title, summary, rationale?, changes: [{id?, path?, text \| model}]}` | proposal id |
| `create_plan` | `{target, base, title, summary, model, tasks}` with task fields from §4.6 | proposal id |
| `list_threads` / `reply_thread` | `{target?, status?}` / `{thread, text}` | threads / ok |
| `ask` / `get_answer` / `wait_for_answer` | `{question, options?, blocking?, refs?}` / `{id}` / `{id, timeoutSec ≤ 600}` | id / answer or `pending` |
| `record_run` | `{task, outcome, summary, verify?, files_changed?, branch?, started?}` | run id |
| `validate_workspace` | `{}` | diagnostics |
| `focus` / `highlight` (P1) | `{ref}` / `{refs, note?}` | ok or `app_not_running` |

### 9.2 CLI
`athena <command>` mirrors MCP: `init`, `validate`, `ls`, `show <ref>`, `search`, `task new|next|claim|release|update|move`, `brief <task>`, `pack <task>`, `propose <path…>`, `ask`, `answer`, `run record`, `integrate agents`, `mcp` (start the server). It adds `--json` for machine output and `--agent <name>` for attribution. Exit codes: 0 ok, 1 validation or policy refusal, 2 usage error, 3 IO error.

### 9.3 Error codes
`not_found`, `invalid_ref`, `validation_failed{diagnostics}`, `stale_base{current}`, `exists`, `proposal_required{hint}`, `not_ready`, `already_claimed{by, expires}`, `policy_denied`, `out_of_root`, `app_not_running`, `unsupported_schema{found}`.

### 9.4 AGENTS.md / CLAUDE.md integration
- Athena owns only the region between `<!-- athena:begin -->` and `<!-- athena:end -->`. If the markers are missing, the section is appended at the end, and only on explicit user action.
- **Generated content:** a short contract summary, the MCP setup line, and the loop "`next_task` → `claim_task` → `get_context_pack` → work → `record_run` → move to Review". It also links to `.athena/README` (generated on `init`, a human-readable explanation of the folder).
- MCP config snippets are shown in the UI. Writing to `.mcp.json` or the Codex config needs a confirmation.

## 10. Security
- **Root boundary** enforced in both adapters (§6.3). Refs and paths are rejected if they escape the root.
- **Rendering:** rehype-sanitize with a strict schema. No raw HTML in previews by default. Mermaid `securityLevel: 'strict'`. External images are blocked; repo-relative images load through a Tauri custom protocol scoped to the root.
- **Tauri:** strict CSP and minimal capabilities. No shell plugin and no `fs` plugin with broad scope, because all file access goes through Athena's own commands.
- **MCP:** no tool executes commands, fetches URLs or reads outside the root. Inputs are zod-validated with size limits (1 MB per text field).

## 11. Schema evolution
- `schema` and block `version` are integers. A reader supports `[1, current]` and refuses higher with `unsupported_schema`.
- Migrations are pure functions in `core/migrate`. They run on explicit user action ("Upgrade workspace"), never silently, and are written as ordinary CAS writes, so the result is a normal Git diff.

## 12. Performance budgets (benchmarked in CI on a reference fixture)
| Scenario | Budget |
|---|---|
| Open workspace, 1,000 files (warm) | ≤ 2 s to an interactive explorer and board |
| Keystroke to render (any editor) | ≤ 100 ms p95; ≤ 16 ms for text input |
| ELK layout, 200 nodes, off thread | ≤ 300 ms |
| External write to UI update | ≤ 1 s |
| Proposal diff, 100 elements | ≤ 500 ms |
| MCP `get_context_pack` | ≤ 300 ms |

---

## 13. Extended features (1.0 scope)

### 13.1 Project starter kit (PRD §6.5)
- **Detection** is a pure function `detectProject(fileList, fileSamples) → {stacks[], testCommand?, hasGit, agentFiles[]}`. Markers: `package.json` (with the `scripts.test` command), `pnpm-lock.yaml`/`yarn.lock`/`bun.lock`, `pyproject.toml`/`uv.lock`, `Cargo.toml`, `go.mod`, `src-tauri/`, `project.godot`.
- **Kit file:** `.athena/templates/kits/<name>.md` with `type: template`, `template: kit`. Its `athena-kit` block lists outputs `[{path, template, mode: create|merge|section}]` and `questions[]` (at most 3). Templates use `{{var}}` substitution only, with no logic.
- **Write modes**
  - `create`: skip if the file exists.
  - `merge`: line-set union for ignore and attributes files.
  - `section`: own the region between `<!-- athena:<name>:begin -->` and `<!-- athena:<name>:end -->`.
- **Preview** shows a per-file diff. Writes use CAS. Git init and the first commit run through the system `git`, only when the user ticks the option. The user's identity is used and no trailers are added.
- **Rules sync:** the `athena:rules` regions in `AGENTS.md` and `CLAUDE.md` are compared byte-for-byte. A mismatch raises validation warning `rules_drift`.
- **Import of legacy docs**, shown as a proposal and never applied directly:
  - `decisions.md` table rows become `docs/decisions/adr-NNN-<slug>.md`
  - `progress.md` items under Active and Deferred become Backlog tasks
  - audit tables become run records, with `outcome` inferred from Pass/Fail text.
- **CLI:** `athena init [--kit <name>] [--git] [--yes]`. MCP has no init tool, because init is a human action.

### 13.2 Live IPC channel (`focus`, `highlight`, deep links)
- Descriptor `<os-temp>/athena/ipc/<sha256(root)>.json` = `{port, token, pid, version}`. Endpoint `http://127.0.0.1:<port>`, header `Authorization: Bearer <token>`.
- Routes: `POST /focus {ref}`, `POST /highlight {refs, note?, ttlSec ≤ 60}`, `GET /health`. Anything else returns 404.
- **Deep links:** the `athena://` scheme is registered at install. `athena://open?root=<abs>&ref=<ref>` focuses an existing window for that root, or opens it. Roots the user has not opened before ask for confirmation.

### 13.3 Live activity and "since you last looked"
- In-memory ring buffer (last 500 events): `{path, docId, actor?, diffSummary, at}`. `actor` is inferred from, in order:
  1. a matching run record's `files_changed`
  2. the claim holder of a task file
  3. the proposal author, when the proposal is accepted
  4. otherwise `external`.
- Per-document `lastSeenText` is captured when the editor gains focus. "Since you last looked" = `diff(lastSeenText, current)`. After a restart, the base is `git show HEAD:<path>` when available.

### 13.4 Traceability and coverage
- The graph is built from refs: requirement (doc anchor) ← links ← task → run → commits. Commits come from `git log --grep <task-id>` and from branch names containing the task ID.
- Coverage warnings:

| Code | Meaning |
|---|---|
| `req_uncovered` | Requirement anchor with no linking task. |
| `ready_without_ac` | Ready task with no acceptance criteria. |
| `screen_unlinked` | Layout with no task. |
| `arch_unowned` | Architecture node with no `paths`. |

### 13.5 Drift detection
- **Architecture:**
  - For each node with `paths`, the globs must match at least one file, otherwise `missing_component`.
  - For each pair of nodes, import edges between their path sets are compared with the diagram's edges:
    - `unexpected_dependency`: an import exists with no diagram edge
    - `stale_edge`: a diagram edge exists with no import.
  - Imports are extracted with a regex per language (JS/TS `import`/`require`, Python `import`/`from`, Rust `use crate::`, Go `import`), not a full parser.
- **Data model:** entities are compared with detected schema sources by field name and type family. Sources: Prisma `schema.prisma`, SQL migrations (`CREATE TABLE`), and TS interfaces named like entities.
- Findings arrive as a proposal of kind `drift-report` with file:line evidence, and are never applied automatically. Run on demand (`athena drift`) or in CI.

### 13.6 API contracts (`athena-api` block)
```yaml
version: 1
endpoints:
  - {id: login, method: POST, path: /auth/login, request: {ref: diagram-model#login-input}, responses: {"200": {ref: diagram-model#session}, "401": {text: invalid credentials}}, sequence: diagram-login-seq}
```
- Shapes reference data-model entities or inline JSON-Schema subsets.
- **OpenAPI 3.1 import/export:** paths, methods, request bodies and responses. Schemas map to entities by name. Unsupported constructs produce diagnostics.

### 13.7 Verification runs (user-triggered)
- Steps come from the task's `verify[]`. In the app, **Run verification** shows the exact commands and asks for confirmation every time.
- Commands run in the project root through the OS shell, with a 10-minute timeout per step and output capped at 200 KB.
- The result is written as a run record (`agent: human`, `outcome` from exit codes).
- The MCP and CLI never run verification. Agents run checks themselves and report them through `record_run`.

### 13.8 GitHub and Git linking
- Read-only, through the system `git` and the user's authenticated `gh` when present.
- Task field `github: {issue?, pr?}` links an issue or PR. Branch and commit association are inferred as in §13.4.
- Status badges come from `gh pr view --json state,statusCheckRollup`, cached in memory for 60 s.
- The only writes to GitHub are the explicit actions "create issue from task" and "create PR description from task". Both show the content first.

### 13.9 Assisted workflows and AI providers
- **Two routes:**
  - **Connected agent:** the user asks their agent, which calls `create_plan` or `create_proposal`.
  - **Built-in provider:** the API key is stored in the OS keychain, never in the project. The model and endpoint are in `settings.ai` (non-secret).
- Every built-in request shows exactly what context is sent (a context-pack preview) and needs consent per project. Results always arrive as proposals.
- **Actions:**
  - tasks from a selection
  - a diagram, layout or doc from a prompt
  - reverse-engineering an architecture or data model from the repository file list plus sampled files, within a token budget.

### 13.10 Agent CLI launch
- `settings.agents` defines launchers as `[{name, command, args}]`, with defaults for `claude` and `codex`.
- **Launch with task** puts the context pack in the clipboard or passes it as a prompt argument, then opens the agent in a new terminal window.
- The command is shown before launch. Athena never adds permission-bypass flags.

### 13.11 Plan import
- **Input:** a Markdown checklist, numbered list or indented outline.
- **Output:**
  - Each top-level item becomes a task.
  - Nested items become checklist entries or subtasks, as the user chooses.
  - With the "sequential" toggle on, each sibling gets `depends_on` on the previous one.
  - `[[ref]]` links are kept.
- The result is returned as a `create_plan` proposal.

### 13.12 Design tokens
- `settings.tokens` holds `{spacing: [4,8,12,16,24,32], type: {body: 14, h1: 24, …}, colors: {primary, surface, text, …}}`.
- Layout `gap` and `padding` may use the aliases `s1`–`s6`. Context packs for tasks linked to layouts include the tokens.

### 13.13 Agents view and Git conflict merge
- The **Agents view** is derived from claims, runs, proposals and questions. It stores nothing new.
- **Git conflict merge:**
  - A managed file containing `<<<<<<<`, `=======` and `>>>>>>>` markers is flagged `git_conflict`.
  - Athena extracts ours and theirs from the markers, and the base from `git show :1:<path>` when present. It then runs the §8.3 merge and offers to write the result.
  - Athena never runs `git add`.

### 13.14 Additional MCP tools
| Tool | Purpose |
|---|---|
| `read_api` / `update_api` | API contracts (`update_api` is proposal-required under guarded policy). |
| `read_model` | Data model. |
| `get_traceability` `{ref}` | The linked chain for a ref. |
| `get_coverage` | Coverage warnings. |
| `import_plan` `{markdown, sequential?}` | Plan import, returned as a proposal. |
| `list_agents_activity` | Agents view data. |

## 14. UI component library

Athena builds no generic UI components from scratch.

| Need | Library |
|---|---|
| App primitives: button, input, select, checkbox, switch, dialog, sheet, popover, tooltip, dropdown and context menu, tabs, badge, card, separator, scroll area, skeleton | **shadcn/ui** (CLI v4, `init --base radix`) on Tailwind CSS v4 (`@tailwindcss/vite`). Components are generated into `apps/desktop/src/components/ui/` and themed through CSS variables (light and dark). |
| App shell: collapsible explorer and inspector | shadcn `Sidebar` + `Resizable` (react-resizable-panels). |
| Command palette, quick-add, type-to-diagram bar | shadcn `Command` (cmdk). |
| Toasts and notifications | shadcn `Sonner`. |
| Task list view, tables | shadcn `Table` + TanStack Table. |
| Forms in the inspector and settings | shadcn `Form` primitives + zod. |
| Icons | lucide-react. |
| Graph canvas | React Flow (`@xyflow/react`) and its UI components (Controls, MiniMap, NodeToolbar, NodeResizer). |
| Drag and drop (board, component tree) | dnd-kit. |
| Document editing | Tiptap for the continuous Visual editor in the prototype. The source editor exposes the same Markdown draft. CodeMirror 6 is planned for code and source editing. |
| Keyboard shortcuts | react-hotkeys-hook. |

- **Wireframe components:** the layout editor renders wireframe components (navbar, card, table, modal and so on) **from the same shadcn components** in a greyscale "wireframe" theme. The library is not reimplemented. As a result, the HTML export can emit matching shadcn/React code as a starting point.
- **Custom code** is written only for domain surfaces no library provides: diagram node shapes, the visual diff overlays, the wireframe frame and resize handles, and the review mode.
- Library versions are checked with Context7 and pinned exactly when the project is scaffolded.
