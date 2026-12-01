import { advance, demoWorkflow, initialSession, nextTask } from '../../core/src/workflow.ts';
import { contextPack } from '../../core/src/workspace.ts';
import { loadNorthstar } from '../../fs/src/northstar.ts';

const help = `Athena prototype · Northstar Markdown workspace

Usage: pnpm athena <command> [--json]

  ls                          List documents and IDs
  show <id>                   Print the original Markdown
  task next [--approved]      Find the next ready task in a sample state
  pack <task> [--approved]    Print scoped Markdown context
  demo                        Simulate approval, claiming, and verification
  mcp                         Start the prototype stdio server

--approved starts an in-memory scenario with the sample proposal approved.
The prototype commands read the bundled sample and leave files untouched.`;

async function main(args: string[]) {
  const json = args.includes('--json');
  const approved = args.includes('--approved');
  const [command, target, ...extra] = args.filter((arg) => arg !== '--json' && arg !== '--approved');
  if (!command || command === 'help' || command === '--help') {
    console.log(help);
    return;
  }
  const valid = !extra.length && (
    (['ls', 'demo', 'mcp'].includes(command) && !target && !approved) ||
    (command === 'show' && target && !approved) || (command === 'pack' && target) ||
    (command === 'task' && target === 'next')
  );
  if (!valid) {
    console.error(help);
    process.exitCode = 2;
    return;
  }
  if (command === 'mcp') {
    await import('../../mcp/src/main.ts');
    return;
  }

  const workspace = await loadNorthstar();
  const print = (value: unknown, plain: string) => console.log(json ? JSON.stringify(value, null, 2) : plain);
  const notFound = () => {
    console.error(`Unknown Northstar ID: ${target}`);
    process.exitCode = 1;
  };

  switch (command) {
    case 'ls': {
      const list = workspace.documents.map(({ id, title, type, path, status }) => ({ id, title, type, path, status }));
      print(list, list.map(({ id, title }) => `${id.padEnd(24)} ${title}`).join('\n'));
      break;
    }
    case 'show': {
      const doc = workspace.documents.find(({ id }) => id === target);
      if (doc) print({ id: doc.id, path: doc.path, text: doc.text }, doc.text.trimEnd());
      else notFound();
      break;
    }
    case 'task': {
      const draft = initialSession(workspace);
      const task = nextTask(workspace, approved ? advance(workspace, draft, { type: 'approve' }) : draft);
      print(task, task ? `${task.id}  ${task.title}` : 'No ready tasks. The sample proposal is awaiting approval.');
      break;
    }
    case 'pack': {
      const markdown = contextPack(workspace, target, approved);
      if (markdown) print({ task: target, markdown }, markdown);
      else notFound();
      break;
    }
    case 'demo': {
      const demo = demoWorkflow(workspace);
      print(demo, [
        `Simulated workflow for ${demo.task}`, demo.transitions.join(' → '),
        ...(demo.run?.results.map(({ criterion, passed }) => `${passed ? 'PASS' : 'FAIL'}  ${criterion}`) ?? []),
      ].join('\n'));
      break;
    }
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 3;
}
