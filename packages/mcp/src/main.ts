import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { actorName, nextTask, WorkspaceError } from '../../core/src/workflow.ts';
import { checkSchema, contextPack, docId, hashValue, stages } from '../../core/src/workspace.ts';
import { screenPlan } from '../../core/src/layout.ts';
import { openWorkspace } from '../../fs/src/northstar.ts';

function result(data: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
}

function reportError(error: unknown) {
  const code = error instanceof WorkspaceError ? error.code : error instanceof z.ZodError ? 'validation_failed' : 'io_error';
  const message = error instanceof Error ? error.message : String(error);
  return { isError: true, content: [{ type: 'text' as const, text: code + ': ' + message }], structuredContent: { code, message } };
}

export async function serveMcp(store: Awaited<ReturnType<typeof openWorkspace>>, name: string) {
  const actor = { kind: 'agent' as const, name: actorName.parse(name) };
  const server = new McpServer({ name: 'athena', version: '0.2.0' });
  const readOnly = { readOnlyHint: true, openWorldHint: false };
  const writeLocal = { openWorldHint: false };
  const protect = <T,>(handler: (args: T) => Promise<ReturnType<typeof result>>) => async (args: T) => {
    try { return await handler(args); } catch (error) { return reportError(error); }
  };
  const missing = (id: string) => { throw new WorkspaceError('not_found', 'Unknown document: ' + id); };
  const write = async (input: unknown) => {
    const outcome = await store.apply(input, actor);
    const doc = outcome.workspace.documents.find(({ id }) => id === outcome.id);
    return result({ id: outcome.id, path: doc?.path, hash: doc?.hash, status: doc?.status });
  };

  const types = ['project', 'diagram', 'layout', 'proposal', 'task', 'doc', 'run', 'settings'] as const;
  server.registerTool('list_documents', {
    description: 'List current Markdown documents in the selected Athena project.', annotations: readOnly,
    inputSchema: { type: z.enum(types).optional() },
  }, protect(async ({ type }: { type?: string }) => result({ documents: (await store.read()).documents
    .filter((doc) => !type || doc.type === type).map(({ id, title, type, status, path, hash }) => ({ id, title, type, status, path, hash })) })));

  server.registerTool('read_document', {
    description: 'Read current Markdown and SHA-256 hash by document ID.', annotations: readOnly, inputSchema: { id: docId },
  }, protect(async ({ id }: { id: string }) => {
    const doc = (await store.read()).documents.find((entry) => entry.id === id);
    if (!doc) return missing(id);
    const { type, path, text, hash } = doc;
    return result({ id, type, path, text, hash, diagnostics: [] });
  }));

  server.registerTool('read_diagram', {
    description: 'Read the applied diagram and its source hash.', annotations: readOnly, inputSchema: { id: docId },
  }, protect(async ({ id }: { id: string }) => {
    const diagram = (await store.read()).diagrams.find((entry) => entry.id === id);
    return diagram ? result({ model: diagram.model, hash: diagram.hash }) : missing(id);
  }));

  server.registerTool('read_layout', {
    description: 'Read the current screen model, linked brief IDs, and hash for a visual plan.', annotations: readOnly, inputSchema: { id: docId },
  }, protect(async ({ id }: { id: string }) => {
    const layout = (await store.read()).layouts.find((entry) => entry.id === id);
    return layout ? result({ id, title: layout.title, model: layout.model, brief: layout.links, hash: layout.hash }) : missing(id);
  }));

  server.registerTool('create_plan', {
    description: 'Propose a structured screen and implementation tasks from a brief. Read the existing layout and its brief first. The proposal is reviewed in Athena before any screen or tasks are applied.',
    annotations: writeLocal, inputSchema: { target: docId, base: hashValue, title: z.string(), summary: z.string(), model: z.record(z.string(), z.unknown()), tasks: screenPlan },
  }, protect(async (args: { target: string; base: string; title: string; summary: string; model: Record<string, unknown>; tasks: z.input<typeof screenPlan> }) => {
    if (!(await store.read()).layouts.some((layout) => layout.id === args.target)) return missing(args.target);
    const { model, tasks, ...proposal } = args;
    return write({ ...proposal, type: 'propose', content: { model }, plan: tasks });
  }));

  server.registerTool('list_tasks', {
    description: 'List current tasks, including their status and claim.', annotations: readOnly, inputSchema: { status: z.enum(stages).optional() },
  }, protect(async ({ status }: { status?: string }) => result({ tasks: (await store.read()).tasks.filter((task) => !status || task.status === status) })));

  server.registerTool('next_task', {
    description: 'Find the next approved, unblocked task with no active claim.', annotations: readOnly, inputSchema: {},
  }, protect(async () => result({ task: nextTask(await store.read()) })));

  server.registerTool('get_context_pack', {
    description: 'Build a scoped task prompt with acceptance criteria first. Include dependency status and latest run summary when available. Linked references use an estimated token budget and omitted references are listed for direct reading. Questions and review-thread notes appear only when stored in linked project documents.',
    annotations: readOnly, inputSchema: { task: docId, budget: z.number().int().positive().max(100_000).optional() },
  }, protect(async ({ task, budget }: { task: string; budget?: number }) => {
    const markdown = contextPack(await store.read(), task, { tokenBudget: budget });
    return markdown ? { content: [{ type: 'text', text: markdown }], structuredContent: { markdown } } : missing(task);
  }));

  for (const tool of ['claim', 'release'] as const) {
    server.registerTool(tool + '_task', {
      description: tool === 'claim' ? 'Claim an approved task using the hash you read.' : 'Release a task you claimed.',
      annotations: writeLocal, inputSchema: { task: docId, base: hashValue },
    }, protect(async (args: { task: string; base: string }) => write({ type: tool, ...args })));
  }

  server.registerTool('create_task', {
    description: 'Create a Draft task with acceptance criteria.', annotations: writeLocal,
    inputSchema: { title: z.string(), requirements: z.string().optional(), acceptance: z.array(z.string()), diagram: docId.optional() },
  }, protect(async (args: { title: string; requirements?: string; acceptance: string[]; diagram?: string }) => write({ ...args, type: 'create-task' })));

  const change = z.object({ id: docId, base: hashValue, text: z.string().optional(), model: z.record(z.string(), z.unknown()).optional() });
  server.registerTool('create_proposal', {
    description: 'Submit a change to one diagram or layout for human review. Provide its current hash and either replacement Markdown or a visual model.',
    annotations: writeLocal,
    inputSchema: { title: z.string(), summary: z.string(), task: docId.optional(), changes: z.array(change).length(1) },
  }, protect(async (args: { title: string; summary: string; task?: string; changes: z.infer<typeof change>[] }) => {
    const { id, base, text, model } = args.changes[0];
    if ((text === undefined) === (model === undefined)) throw new WorkspaceError('validation_failed', 'Provide either text or model.');
    return write({ type: 'propose', target: id, base, title: args.title, summary: args.summary, task: args.task,
      content: text === undefined ? { model } : { text } });
  }));

  server.registerTool('record_run', {
    description: 'Record actual verification results for a claimed task. Passing all required checks sends it to human review.',
    annotations: writeLocal, inputSchema: { task: docId, base: hashValue, summary: z.string(), verify: z.array(checkSchema).optional(), checks: z.array(checkSchema).optional() },
  }, protect(async (args: { task: string; base: string; summary: string; verify?: z.infer<typeof checkSchema>[]; checks?: z.infer<typeof checkSchema>[] }) => {
    if (args.verify && args.checks && JSON.stringify(args.verify) !== JSON.stringify(args.checks)) {
      throw new WorkspaceError('validation_failed', 'Provide either verify or checks, or provide identical arrays in both fields.');
    }
    const checks = args.verify ?? args.checks;
    if (!checks) throw new WorkspaceError('validation_failed', 'Provide verification results in verify or checks.');
    const { verify: _verify, checks: _checks, ...base } = args;
    return write({ ...base, type: 'record-run', checks });
  }));

  server.registerTool('validate_workspace', {
    description: 'Read parsing diagnostics and open proposal conflicts.', annotations: readOnly, inputSchema: {},
  }, protect(async () => {
    const workspace = await store.read();
    return result({ diagnostics: [...workspace.diagnostics, ...workspace.proposals.flatMap(({ issue, path, status }) =>
      issue && status === 'open' ? [{ path, message: issue }] : [])] });
  }));

  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { root: { type: 'string' }, agent: { type: 'string' } } });
    await serveMcp(await openWorkspace(values.root), values.agent ?? process.env.ATHENA_AGENT ?? 'MCP agent');
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 3;
  }
}
