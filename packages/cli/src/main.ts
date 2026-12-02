import { parseArgs } from 'node:util';
import { ZodError } from 'zod';
import { actorName, human, nextTask, WorkspaceError, type Action } from '../../core/src/workflow.ts';
import { contextPack } from '../../core/src/workspace.ts';
import { initializeWorkspace, openWorkspace } from '../../fs/src/northstar.ts';

const help = 'Athena · Local Markdown workspace\n\n' + [
  'pnpm athena [--root <folder>] [--agent <name>] [--json] <command>',
  '',
  'init [--sample]                    Create a blank workspace or opt into the sample',
  'ls                                List workspace documents',
  'show <id>                         Read Markdown and its hash',
  'validate                          Check workspace files',
  'task next                         Find an approved task',
  'task ready|claim|release|verify <task>',
  'pack <task> [--budget <tokens>]   Read the scoped task prompt (default: workspace setting)',
  'propose <visual-id> <markdown>    Submit project-relative Markdown for review (--title, --summary, --task)',
  'proposal approve <proposal>       Accept a design proposal as the human reviewer',
  'proposal request-changes <proposal> <feedback>',
  'run record <task> <json>           Report real checks from a project-relative JSON file',
  'mcp                               Start the stdio server',
].join('\n');

function need(value: string | undefined, message: string) {
  if (!value) throw new WorkspaceError('usage', message);
  return value;
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      root: { type: 'string' }, agent: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' }, budget: { type: 'string' },
      base: { type: 'string' }, title: { type: 'string' }, summary: { type: 'string' }, task: { type: 'string' }, sample: { type: 'boolean' },
    },
  });
  const [command, first, second, third] = positionals;
  const agent = values.agent ?? process.env.ATHENA_AGENT;
  const actor = agent ? { kind: 'agent' as const, name: actorName.parse(agent) } : human;
  if (!command || command === 'help' || values.help) { console.log(help); return; }
  const print = (data: unknown, text: string) => console.log(values.json ? JSON.stringify(data, null, 2) : text);

  if (command === 'init') {
    if (actor.kind === 'agent') throw new WorkspaceError('policy_denied', 'A human must initialize the workspace.');
    const path = values.root ?? first ?? process.env.ATHENA_ROOT;
    if (values.sample) need(path, 'Pass --root to choose a folder for the sample workspace.');
    const directory = await initializeWorkspace(path, { sample: values.sample });
    print({ directory }, 'Workspace: ' + directory);
    return;
  }

  const store = await openWorkspace(values.root);
  if (command === 'mcp') {
    const { serveMcp } = await import('../../mcp/src/main.ts');
    await serveMcp(store, agent ? actor.name : 'MCP agent');
    return;
  }
  const workspace = await store.read();

  if (command === 'ls') {
    const list = workspace.documents.map(({ id, title, type, path, status, hash }) => ({ id, title, type, path, status, hash }));
    print(list, list.map(({ id, title }) => id.padEnd(30) + title).join('\n'));
    return;
  }
  if (command === 'show') {
    const doc = workspace.documents.find(({ id }) => id === first);
    if (!doc) throw new WorkspaceError('not_found', 'Unknown document: ' + first);
    print({ id: doc.id, path: doc.path, text: doc.text, hash: doc.hash }, doc.text.trimEnd());
    return;
  }
  if (command === 'pack') {
    const budget = values.budget === undefined ? undefined : Number(values.budget);
    if (budget !== undefined && (!Number.isInteger(budget) || budget < 1 || budget > 100_000)) {
      throw new WorkspaceError('usage', 'Pass --budget as a positive integer up to 100000 estimated tokens.');
    }
    const markdown = contextPack(workspace, need(first, 'Enter a task ID.'), { tokenBudget: budget });
    if (markdown === null) throw new WorkspaceError('not_found', 'Unknown task: ' + first);
    print({ task: first, markdown }, markdown);
    return;
  }
  if (command === 'validate') {
    const diagnostics = [...workspace.diagnostics, ...workspace.proposals.flatMap(({ issue, path, status }) =>
      issue && status === 'open' ? [{ path, message: issue }] : [])];
    print({ diagnostics }, diagnostics.length ? diagnostics.map(({ path, message }) => path + ' — ' + message).join('\n') : 'Workspace files are valid.');
    if (diagnostics.length) process.exitCode = 1;
    return;
  }
  if (command === 'task' && first === 'next') {
    const task = nextTask(workspace);
    const warnings = task?.warnings ?? [];
    const warningText = warnings.map((warning) => warning.code === 'scope_conflict'
      ? 'Scope conflict: ' + warning.agent + ' is working on ' + warning.task + ' in ' + warning.paths.join(', ')
      : warning.code).join('\n');
    print(task, (task ? task.id + '  ' + task.title : 'No approved task is ready to claim.') + (warningText ? '\n' + warningText : ''));
    return;
  }

  const taskBase = (id: string | undefined) => {
    const task = workspace.tasks.find((entry) => entry.id === id);
    if (!task) throw new WorkspaceError('not_found', 'Unknown task: ' + id);
    return { task: task.id, base: values.base ?? task.hash };
  };

  let action: Action;
  if (command === 'task' && (first === 'ready' || first === 'claim' || first === 'release' || first === 'verify')) {
    action = { type: first, ...taskBase(second) };
  } else if (command === 'proposal' && (first === 'approve' || first === 'request-changes')) {
    const proposal = workspace.proposals.find(({ id }) => id === second);
    if (!proposal) throw new WorkspaceError('not_found', 'Unknown proposal: ' + second);
    const input = { proposal: proposal.id, base: values.base ?? proposal.hash, contentBase: (proposal.screen?.proposed ?? proposal.proposed)?.hash };
    action = first === 'approve' ? { type: 'approve', ...input } : { type: 'request-changes', ...input, feedback: need(third, 'Enter feedback.') };
  } else if (command === 'propose') {
    const diagram = workspace.diagrams.find(({ id }) => id === first) ?? workspace.layouts.find(({ id }) => id === first);
    if (!diagram) throw new WorkspaceError('not_found', 'Unknown diagram or layout: ' + first);
    action = {
      type: 'propose', target: diagram.id, base: values.base ?? diagram.hash, task: values.task,
      title: need(values.title, 'Provide a proposal title with --title.'), summary: need(values.summary, 'Describe the change with --summary.'),
      content: { text: await store.readInput(need(second, 'Enter the project-relative Markdown file.')) },
    };
  } else if (command === 'run' && first === 'record') {
    const report = JSON.parse(await store.readInput(need(third, 'Enter the project-relative JSON report.'))) as {
      summary?: string; checks?: Extract<Action, { type: 'record-run' }>['checks']; verify?: Extract<Action, { type: 'record-run' }>['checks'];
    };
    if (report?.checks && report?.verify && JSON.stringify(report.checks) !== JSON.stringify(report.verify)) {
      throw new WorkspaceError('validation_failed', 'Report both checks and verify only when their arrays are identical.');
    }
    const checks = report?.checks ?? report?.verify;
    if (typeof report?.summary !== 'string' || !Array.isArray(checks)) {
      throw new WorkspaceError('validation_failed', 'The run report needs a summary and a checks or verify array.');
    }
    action = { type: 'record-run', ...taskBase(second), summary: report.summary, checks };
  } else {
    throw new WorkspaceError('usage', help);
  }

  const outcome = await store.apply(action, actor);
  const document = outcome.workspace.documents.find(({ id }) => id === outcome.id);
  print({ id: outcome.id, status: document?.status, path: document?.path, hash: document?.hash }, outcome.id + (document?.status ? '  ' + document.status : ''));
}

try { await main(); } catch (error) {
  const code = error instanceof WorkspaceError ? error.code : error instanceof ZodError || error instanceof SyntaxError ? 'validation_failed' : error instanceof TypeError ? 'usage' : 'io_error';
  console.error(code + ' — ' + (error instanceof Error ? error.message : String(error)));
  process.exitCode = code === 'usage' ? 2 : code === 'io_error' ? 3 : 1;
}
