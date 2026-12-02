# Athena

Write a brief, design a screen, and hand the approved work to a coding agent. The local app, CLI, and MCP server share the same project Markdown.

## Open Athena

Use Node 22.18+ and pnpm. From the Athena checkout, run:

```sh
pnpm install
pnpm dev
```

Open [Athena](http://127.0.0.1:5173/). The first launch creates `.athena-workspaces/workspace` with one empty diagram. Decisions, diagrams, tasks, claims, and run reports live in that project's `.athena/` folder.

1. Open **Docs → New document** and write the outcome, constraints, and edge cases. Save the brief and use **Design screen** to link it to a blank screen or a template.
2. Compose the screen with stack, row, or grid sections. Check desktop, tablet, and mobile and attach state or interaction notes to the blocks the agent will build.
3. Use **Plan tasks** to draft work from the screen, or **Plan with an agent** to copy a scoped prompt for a connected agent. Agent changes show up under **Needs review**, where you can compare **Current** and **Proposed** and approve or request changes. Approved screen plans create draft tasks, with prerequisites and acceptance criteria attached.
4. Open **Work plan** and queue the drafts when they’re ready. An agent claims the next eligible task and reads its context pack. Passing the required checks moves the task to **Review**. Use **Verify and mark done** to complete it and unlock dependent work.

Drag cards to reorder a column or move between stages. The insertion line marks where the card will land. A drop into **Review** opens the run form, and approval and verification gates still apply. With the keyboard, focus a card, pick it up with **Space**, move with the arrow keys, and drop with **Space**. Use **Ctrl+K** or **⌘K** to find a task, diagram, document, or review.

Use **Add first box** to start a diagram and type its name. **Enter** saves and **Esc** cancels. Pull a **+** handle onto an existing box to connect them, or drop on an empty spot to type a new box there. Double-click a box to rename it. To connect by keyboard, select a box and press **C**, use the arrow keys to choose the destination, and press **Enter**. Athena arranges the canvas, routes connectors around boxes where space allows, and picks up external Markdown changes automatically.

## Connect the CLI and MCP

Run these from the Athena checkout. The CLI and MCP use the same workspace folder as the app by default.

```sh
pnpm athena ls
pnpm athena --agent Codex task next
pnpm athena --agent Codex task claim TASK_ID
pnpm athena pack TASK_ID
pnpm athena --help
```

Replace `TASK_ID` with the ID returned by `task next`. The claim command requires a Ready task. Add `--json` for structured CLI output. The CLI can also submit a diagram proposal using a project-relative Markdown file. To report a run from the CLI, use `pnpm athena --agent Codex run record <task-id> <project-relative-report.json>` with a summary and a list of checks:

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

Open **Connect an agent** to copy the Codex setup command or MCP settings for the current project. An agent can read the brief and layout with `read_document` and `read_layout`, then submit a screen and its work with `create_plan`. The agent uses `next_task`, `claim_task`, and `get_context_pack` to start implementation, then `record_run` to report its checks. Pass the returned document hash as `base` when a tool requests it.

## Use another project

Use **Projects** in the workspace menu to switch projects or open an existing Athena folder by path. **New project** supports a standalone workspace or an existing code folder. For a command-line start, use `pnpm athena init --root <folder>`. Add `--sample` only when you want Northstar in a separate folder. Set `ATHENA_ROOT` before launching the browser app to choose its default and pass the same `--root` to CLI or MCP clients.

```powershell
$env:ATHENA_ROOT = 'E:/Projects/northstar'
pnpm dev
```

## Check the build

Run `pnpm test` and `pnpm build`. To serve the built app locally, run `pnpm preview`. The documented next native milestone is in [docs/progress.md](docs/progress.md).
