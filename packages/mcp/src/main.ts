import { McpServer } from '@modelcontextprotocol/server';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { advance, demoWorkflow, initialSession, nextTask, sessionTasks } from '../../core/src/workflow.ts';
import { contextPack, stages } from '../../core/src/workspace.ts';
import { documentResult, loadNorthstar } from '../../fs/src/northstar.ts';

const workspace = await loadNorthstar();
const draft = initialSession(workspace);
const server = new McpServer({ name: 'athena-prototype', version: '0.1.0' });
const readOnly = { readOnlyHint: true, openWorldHint: false };

function result(data: Record<string, unknown>) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
}

function missing(id: string) {
  return { isError: true, content: [{ type: 'text' as const, text: `not_found: ${id}` }] };
}

function sampleSession(approved = false) {
  return approved ? advance(workspace, draft, { type: 'approve' }) : draft;
}

server.registerTool('list_documents', {
  description: 'List bundled Northstar Markdown documents.', annotations: readOnly,
  inputSchema: { type: z.enum(['project', 'diagram', 'proposal', 'task', 'doc']).optional() },
}, ({ type }) => result({ documents: workspace.documents.filter((doc) => !type || doc.type === type)
  .map(({ id, title, type, path, status }) => ({ id, title, type, path, status })) }));

server.registerTool('read_document', {
  description: 'Read the original Northstar Markdown and SHA-256 hash by document ID.', annotations: readOnly,
  inputSchema: { id: z.string() },
}, ({ id }) => {
  const doc = workspace.documents.find((entry) => entry.id === id);
  return doc ? result(documentResult(doc)) : missing(id);
});

server.registerTool('read_diagram', {
  description: 'Read the current diagram model and its source hash.', annotations: readOnly,
  inputSchema: { id: z.string() },
}, ({ id }) => id === workspace.diagram.id
  ? result({ model: workspace.currentDiagram, hash: documentResult(workspace.diagram).hash }) : missing(id));

server.registerTool('list_tasks', {
  description: 'List Northstar tasks from the original or simulated approved state.', annotations: readOnly,
  inputSchema: { status: z.enum(stages).optional(), approved: z.boolean().optional() },
}, ({ status, approved }) => result({ tasks: sessionTasks(workspace, sampleSession(approved))
  .filter((task) => !status || task.status === status) }));

server.registerTool('next_task', {
  description: 'Find the next ready sample task. Approval can be simulated for this request.', annotations: readOnly,
  inputSchema: { approved: z.boolean().optional() },
}, ({ approved }) => result({ task: nextTask(workspace, sampleSession(approved)) }));

server.registerTool('get_context_pack', {
  description: 'Return the scoped Markdown an agent would receive for a sample task.', annotations: readOnly,
  inputSchema: { task: z.string(), approved: z.boolean().optional() },
}, ({ task, approved }) => {
  const markdown = contextPack(workspace, task, approved);
  return markdown ? { content: [{ type: 'text', text: markdown }], structuredContent: { markdown } } : missing(task);
});

server.registerTool('demo_workflow', {
  description: 'Simulate human approval, agent claim, a reported run, and human verification. No checks are executed.',
  annotations: readOnly,
  inputSchema: {},
}, () => result(demoWorkflow(workspace)));

await server.connect(new StdioServerTransport());
