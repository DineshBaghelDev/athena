# Athena

Review a diagram change, hand approved work to a coding agent, and verify its results. Athena stores the workspace in Markdown files that the browser app, CLI, and MCP server share.

## Open Athena

Use Node 22.18+ and pnpm. From the Athena checkout, run:

```sh
pnpm install
pnpm dev
```

Open [Athena](http://127.0.0.1:5173/). The first launch creates Northstar in `.athena-workspaces/northstar`. This is a writable starter project. Decisions, diagrams, tasks, claims, and run reports live in its `.athena/` folder.

1. Open **Streaming retries**. Compare **Current** and **Proposed**. Approve the proposal or save feedback.
2. Open the linked task. Approval moves it to **Ready**. Claim it in Athena or through an agent tool, and use **View context pack** for the acceptance criteria and applied diagram.
3. Record the results of checks you actually ran. Passing all required checks moves the task to **Review**. **Verify and mark done** is the final human decision.

Drag cards to reorder a column or move between stages. The insertion line marks where the card will land. A drop into **Review** opens the run form, and approval and verification gates still apply. With the keyboard, focus a card, pick it up with **Space**, move with the arrow keys, and drop with **Space**. Use **Ctrl+K** or **⌘K** to find a task, diagram, document, or review.

On the Current diagram, drag nodes to move them or select a node and use a **+** on any side to add a connected node. Double-click open canvas to add a standalone node, or double-click a node to rename it. **Enter** saves the label and **Esc** cancels. Use Undo and Redo in the canvas toolbar for recent edits in this session. **Diagram actions → New proposal** opens the review workflow. The browser reads external Markdown changes automatically.

## Connect the CLI and MCP

Run these from the Athena checkout. The CLI and MCP use the same Northstar folder as the app by default.

```sh
pnpm athena ls
pnpm athena --agent Codex task next
pnpm athena --agent Codex task claim task-retry-routing
pnpm athena pack task-retry-routing
pnpm athena --help
```

The claim command requires a Ready task. Add `--json` for structured CLI output. The CLI can also submit a diagram proposal using a project-relative Markdown file. To report a run from the CLI, use `pnpm athena --agent Codex run record <task-id> <project-relative-report.json>` with a summary and a list of checks:

```json
{
  "summary": "Compared the applied diagram with the approved proposal.",
  "checks": [
    {
      "step": "The exact acceptance criterion or verification instruction",
      "result": "passed",
      "excerpt": "Optional evidence"
    }
  ]
}
```

Results are `passed`, `failed`, or `not-run`. Failed or incomplete checks are recorded and leave the task In progress.

For an MCP client, use `node` as the command and pass the absolute path to `packages/mcp/src/main.ts`, then `--agent` and the agent name. Add `--root` and the absolute project path if selecting another workspace. The live tools include `read_diagram`, `create_proposal`, `next_task`, `claim_task`, `get_context_pack`, and `record_run`. Pass the returned document hash as `base` when a tool requests it. Athena records results that an agent or reviewer reports.

## Use another project

Create a starter project with `pnpm athena init --root <folder>`, or point Athena at an existing supported `.athena/` workspace. Set `ATHENA_ROOT` before launching the browser app, and pass the same `--root` to CLI or MCP clients. In PowerShell:

```powershell
$env:ATHENA_ROOT = 'E:/Projects/northstar'
pnpm dev
```

## Check the build

Run `pnpm test` and `pnpm build`. To serve the built app locally, run `pnpm preview`. The documented next native milestone is in [docs/progress.md](docs/progress.md).
