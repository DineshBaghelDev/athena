# Audit log

Verification evidence. Records only checks that actually ran.

## 2026-12-01: project setup

| Check | Result |
| --- | --- |
| Toolchain present | node v26.13.1, npm 11.21.2, pnpm 11.28.12, bun 1.4.3, rustc/cargo 1.100.0, git 2.47.1. |
| Context7: MCP TypeScript SDK | Current major is v2 (v2.4.0). Server package `@modelcontextprotocol/server`, `registerTool` with zod v4 `inputSchema`, stdio transport from `@modelcontextprotocol/server/stdio`. |
| Context7: Tauri v2 sidecars | `bundle.externalBin` with `binaries/<name>-<target-triple>`. Confirms the sidecar approach for `athena-mcp`. |
| Code | None yet. No builds or tests have run. |

## Known limitations

- Library versions other than the MCP SDK and Tauri have not been checked yet. Check them with Context7 at M0 scaffold time.

## 2026-12-01: spec update

| Check | Result |
| --- | --- |
| Context7: shadcn/ui | CLI v4 supports `init --base radix` (or Base UI). Vite setup uses `tailwindcss` + `@tailwindcss/vite` and an `@` alias. Components are added with `npx shadcn@latest add <name>`. |
| Implementation | Not started. A version lookup (`npm view`) was stopped at the user's request, and no files were scaffolded. |

## 2026-12-01: Northstar prototype

| Check | Result |
| --- | --- |
| Workflow and stdio (`pnpm test`) | Five tests passed. Covered diagram additions, approval gating, feedback and reset, failed verification, the complete demo, and MCP initialization and calls. |
| Production bundle (`pnpm build`) | Strict TypeScript and Vite build passed. Opened the built app with `pnpm preview` in the in-app browser and checked the rendered proposal. |
| Browser workflow | In-app browser at 1536 × 1024 and the default 910 × 678 viewport. Compared Current and Proposed, opened the scoped context, approved, simulated a claim, reported checks, and verified the task. Also checked feedback, reset and inspector visibility. |
| Mobile | At 390 × 844, the layout stacked without horizontal overflow and approval opened the Ready task. |
| Agent CLI | `demo` reached Done, and `task next` returned no candidate until the sample approval was enabled. Parsed JSON output for `demo` and the approved context pack. |

The desktop rendering was compared with the design concept at 1536 × 1024. The three pane widths, toolbar height, title and inspector typography, dot grid and node spacing, and placement of the approval actions were checked. The comparison exposed extra spacing inside the node labels and missing divider lines, which were corrected. The implemented graph follows the two-way retry route from the fixture. The footer shows the actual sample file path and a sample status, and the inspector has a working hide control.

## 2026-12-01: Live workspace and agent handoff

| Check | Result |
| --- | --- |
| `pnpm test` | Seven tests passed, covering surgical Markdown edits, stale proposals, the human approval gate, competing CLI claims, directory boundaries, and live MCP proposal, claim, context, and run calls. |
| `pnpm build` | Strict TypeScript and the Vite production build passed. |
| Browser and CLI handoff | In the built app, compared diagram versions, saved feedback, created a task and a proposal, and approved the change. The CLI found and claimed that task and read the new diagram route in its context pack. The browser showed the CLI claim without a reload. |
| Verification and persistence | Recorded a check against the applied diagram in the browser, marked the task Done, read the task and run report on disk, and restarted the preview server. The applied node, Done task, and recorded result reopened from Markdown. |
| Browser controls | Checked documentation navigation, canvas zoom and reset, and the agent connection dialog. At 390 × 844 the page had no horizontal overflow. The isolated production test produced no browser errors or warnings. |
| Review history and concurrent refresh | Submitted a diagram removal through the CLI. Approved it in one tab while a second tab was refreshing, then inspected the removed node in the saved Before view and confirmed it was absent from Current. |

The test used a separate writable workspace. The default Northstar project was left at its initial review state.

## 2026-12-01: Direct canvas editing and Kanban

| Check | Result |
| --- | --- |
| Pointer drag | Reordered cards within Draft and Done, moved a task from Draft through Ready and In progress, and opened the run form by dropping it into Review. After reporting the check, dropped the task into Done. The same-column order updated immediately and was still present after reload. |
| Keyboard and gates | Used Space and the arrow keys to move a task into Ready. A linked task with an open proposal stayed in Draft and showed the reason after a refused drop. |
| Canvas | Added a connected node from a directional control and confirmed immediate label focus. Renamed a node inline and added a standalone node by double-clicking the pane. Adding in view kept existing nodes stationary. An offscreen insertion moved the camera only far enough to show the input, and Escape canceled the draft. |
| Layout | Before, Done was clipped at 910 × 678. All five columns now fit at that size. At 390 × 844 the board scrolls inside its own region, and the canvas add and cancel controls worked. The browser reported no errors or warnings in the isolated run. |
| Tests and build | All nine tests and the strict TypeScript/Vite build passed. |

## 2026-12-01 — Workspace interaction redesign

| Check | Result |
| --- | --- |
| Kanban | Used native pointer input in an isolated project to reorder a lane, move a task across lanes, and attempt a move blocked by a dependency. The blocked task stayed in its lane and the app explained the gate. Reordered two Done cards and confirmed their order after reloading the final build. |
| Canvas | Moved an existing node, undid and redid the move, added a connected node from its parent's directional control, and confirmed the saved node and placement after reloading. The final build drew the graph from its model connections and loaded the manual overrides. |
| Review and handoff | Approved a proposal, opened its linked task directly, claimed it with the CLI, and confirmed the claim on the browser board. Recorded test check results in the isolated workspace and verified the task to Done. Confirmed the accepted proposal exposes Before and Current. |
| Navigation and layout | Opened a task with Ctrl+K and closed its details with Escape. At 390 × 844 the review was reachable below the shorter canvas with no horizontal page overflow, and Close review returned to editing. No browser warnings or errors were recorded in the final handoff check. |
| Unchanged workspace polling | Five same-project conditional requests through Node fetch returned 304. Median local response time was 153 ms before and 6 ms after. A CLI claim was visible to the workspace API with filesystem polling active. |
| Tests and build | All 11 tests and the strict TypeScript/Vite build passed. New checks cover graph ranks driven by actual connections, disconnected cycles, manual placement, and CAS-safe history restore. |

## 2026-12-01 — Direct connector creation and clean start

| Check | Result |
| --- | --- |
| Canvas editing | Pulled a connector with the native pointer onto an occupied spot. The existing automatic box moved, and the new box opened at the drop. Verified that the first key typed went straight into the box, then selected a type and saved with Enter. A click on the handle also focused the label and Escape discarded the draft. |
| Layout and persistence | The saved diagram reopened with six nonoverlapping boxes and five routed connectors. Undo removed the added box and connector and redo restored both. |
| Review | Submitted a new diagram change through the CLI as a test agent. It appeared under Needs review and applied from the browser. The manual proposal form was absent. |
| Clean start | Opened the separate blank project in the browser, confirmed the canvas and board were empty, and confirmed zero nodes, edges, tasks, and proposals through the workspace API. |
| Tests and build | All 13 tests passed, including blank initialization, retained user records, persisted node type and placement, and connector detours. The TypeScript/Vite build passed and the design detector returned no findings. |

## 2026-12-01 — Connecting existing boxes

| Check | Result |
| --- | --- |
| Pointer drops | On the built app in an isolated project, dropped a connector on a box and confirmed four boxes stayed in their original positions. Duplicate, self, and off-canvas drops left the box and edge counts unchanged. Dropping on open canvas still opened the name editor, and Escape discarded that draft. |
| Keyboard and edge editing | Used Shift+Enter on a handle, changed the highlighted target with the arrow keys, canceled with Escape, and made a reverse connection with Enter. Labeled and removed a connector, undid the removal, and confirmed the labeled connector reappeared after reloading. The checked flow reported no browser errors or warnings. |
| Persistence | New core tests cover connection writes with YAML comments and CRLF, same-direction duplicates, reverse connections, stale hashes, agent policy, label clearing, deletion, and undo. The existing live workspace reopened after the preview restarted and accepted the connector action schema. |
| Tests and build | All 15 tests and the TypeScript/Vite production build passed. The design detector returned no findings. |

## 2026-12-02 — Visual planning and agent handoff

| Check | Result |
| --- | --- |
| Brief and layout | In an isolated browser project, created a Markdown brief, previewed and saved it, created a linked dashboard, and added an implementation block. After reload both the brief and screen reopened. The new-block label received focus. An unsaved block label survived switching to the board and back, then saved without a stale warning. |
| Agent and verification | Submitted a layout and task over MCP stdio. Athena showed different Current and Proposed canvases and the exact check in the review. Approved and queued the task in the browser, claimed it with the CLI, inspected the Mobile preview, and recorded the check with the CLI. The browser showed the task in Review. Human verification moved it to Done, and its linked brief still opened. Automated stdio coverage also verifies that a dependent task becomes claimable only after its prerequisite is verified. |
| Project and mobile behavior | At 390 × 844 the compact navigation returned from the board to Diagrams, and task details used the document flow. Created a project in a separate temporary folder from the project switcher. The new project started with an empty diagram and board and contained none of the earlier project’s documents or layouts. Switched back and reopened the original layout. No browser warnings or errors were reported by the final isolated check. |
| Independent review | Separate reviewers checked interaction, persistence and the agent contract. Follow-up changes addressed missing mobile diagram navigation, board details obscuring keyboard focus, canonical project sessions, layout draft handling, context budgets and dependency outcomes, and scope-overlap warnings. Remaining native and editor work is recorded in `docs/progress.md`. |
| Tests and build | `pnpm build` and all 22 tests passed. The design detector returned no findings. The active local project reopened on port 5175 with the identical workspace revision and the new agent-connection endpoint. |

## 2026-12-02 — Direct layout editing

| Check | Result |
| --- | --- |
| Canvas placement (M5-03) | At 1440 × 900 in Chromium, dragged a row and grid from the palette, inserted a heading before the row, and placed blocks side by side. Moved a card into the grid and moved the grid with its child using the keyboard. Escape canceled a second move and focus returned to the grip. |
| Sizing and responsive preview (M5-04) | Resized a card by both edges and observed its dimensions change. Reloading retained the saved dimensions, sibling order, and nesting. Phone preview stacked the row and hid editor controls. At 390 × 844, the editor fit the viewport and a touch drag nested a section in the grid. |
| Persistence | The layout regression covers guarded insertion and reparenting, stable block IDs, subtree metadata, BOM, CRLF, surrounding prose, invalid and stale destinations, no-op moves, and clearing height. |
| Build and tests | The production build and all 23 tests passed. The isolated Chromium interaction checks reported no console warnings or errors. The updated preview reopened the existing project with the same workspace revision and displayed its saved layout with the palette. |

## 2026-12-02 — Layout sizing and block previews

| Check | Result |
| --- | --- |
| Reported dashboard regression | An independent Chromium check on the previous build reproduced a three-card grid retaining its empty track after deletion and blocking width growth. The updated grid reclaimed the track, both surviving cards resized, successive constrained drags moved in the intended direction, and the rendered size indicator matched measured bounds. |
| Canvas gestures and persistence | Edge and corner drags changed the relevant dimensions. After reload, the rendered bounds matched the saved layout. The tablet and phone dimension editor uses the selected viewport, and a cleared size override inherits the base. A shortened input kept its painted and hit-tested content inside its own block. |
| Palette and preview | Sidebar nesting and desktop-to-phone stacking passed independent browser checks. The renderer provides distinct list, table, card, and image faces. Preview supported select changes, input typing, checkbox toggling, repeated control state, disabled states, and linked-screen navigation. |
| Compatibility | An independent test opened older layout YAML with an existing navbar child, an empty sidebar, unsupported block types, unavailable links, and a mobile visibility override. Inserting a sidebar child preserved the unknown YAML field and comment. The existing project reopened in the production preview with the same saved workspace revision. |
| Build and tests | `pnpm build` and all 24 tests passed. Core coverage includes navigation block containment, cycle rejection, and viewport size edits preserving other responsive fields. |

## 2026-12-02 — Compact layout and linked removal

| Check | Result |
| --- | --- |
| Screenshot replay | Independent Chromium QA on an isolated copy measured the original 16 px sidebar overlapping the next card. After the fix the boxes occupied x=230–374 and x=374–602 at 870 × 670, the sidebar title stayed on one line, and both could be resized without overlap. Phone preview stacked them, and the 40 px nested grid test also kept its boxes separate. |
| Compact editing | Independent Chromium QA switched palette categories at the narrow viewport and verified that merely opening or previewing the layout preserved the Markdown bytes. |
| Linked removal | Independent Chromium QA confirmed removing a linked sidebar preserved the task ID, title, status, body, and acceptance criteria, with the task link reattached to the screen. Core tests verified stale confirmations and preservation of YAML comments and external aliases. |

## 2026-12-02 — Directional placement, live properties, and Delete

| Check | Result |
| --- | --- |
| Mouse build | Built a screen from a blank layout with a Sidebar and Workspace beside it, dragged a Button into the Workspace, and centered it in the inspector. The alignment rendered before the save response and persisted after reload. Independent Chromium QA also exercised all four insertion sides, other siblings, mobile reflow, and invalid input. |
| Keyboard removal | Delete kept ordinary text editing inside property fields. Deleting a layout section removed its child button and retained the linked task on the screen. Deleting a diagram node removed the incident connector, and Undo restored both. |
| Automated verification | All 29 tests and the production build passed. Core tests cover directional grouping, legacy YAML and alignment reset, nested links, diagram undo and redo, and hash races. |

## 2026-12-02 — Visual Markdown editing

| Check | Result |
| --- | --- |
| In-place editing | Independent Chromium QA edited the second of two identical paragraphs, switched directly to a later heading after changing paragraph length, edited a nested list and a fenced block, and switched between Visual and Source with changes pending. Ctrl+S saved while the active block still held focus. |
| Source preservation | The saved CRLF/BOM fixture matched the original bytes outside the intended replacements, including Markdown comments, hard breaks, nesting, and frontmatter. Both empty ATX heading forms retained their delimiters, and a newly appended paragraph rendered its formatting after save. |
| Compact view and build | Visual editing fit at 390 px with all workspace navigation icons visible. The production build and all 29 tests passed. |

## 2026-12-02 — Direct document entry and vertical positioning

| Check | Result |
| --- | --- |
| Docs | Independent Chromium QA opened saved and blank documents directly, typed into rendered blocks, started the next paragraph with Enter, and saved with Ctrl+S while the editor had focus. Switching to Source and discarding a draft preserved the expected Markdown bytes, including comments, CRLF and BOM. |
| Layouts | Independent Chromium QA used the button's Vertical position control in a workspace beside a sidebar. Centering worked in stacks, rows and grids, while horizontal placement stayed independent. Phone reflow, clearing a legacy position, shorter containers, screen Height and reopening the layout were exercised. |

## 2026-12-03 — Tiptap document editor

| Check | Result |
| --- | --- |
| Continuous editing | Independent Chromium QA created and edited a formatted document with headings, bold, italic, both list types, and undo and redo. The Markdown draft survived switching views, saving, and reopening. |
| Markdown preservation | Independent production-preview QA checked legacy Source editing and preserved unrelated raw Markdown, including duplicate-looking paragraphs with different delimiters, a tilde fence, blank lines, frontmatter, BOM and CRLF. Four automated tests cover source preservation, literal text, separate lists, and Source fallback. |
| Production build and review | `pnpm build` passed. An independent code review rechecked Markdown serialization and modifier-click links after fixes. The local preview served the new editor with the existing workspace revision. |
| Full test suite | All 33 tests passed with Node test concurrency set to 1. The first parallel run timed out in the MCP integration test. |
