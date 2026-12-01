import { parse } from 'yaml';
import { z } from 'zod';

export const fixtureFiles = {
  project: 'project.md',
  diagram: 'diagrams/ingestion.md',
  proposal: 'proposals/prop-014/proposal.md',
  proposalDiagram: 'proposals/prop-014/files/diagrams/ingestion.md',
  retry: 'tasks/retry-routing.md',
  contract: 'tasks/event-contract.md',
  metrics: 'tasks/retry-metrics.md',
  notes: 'docs/pipeline.md',
} as const;

export type FixtureFiles = Record<keyof typeof fixtureFiles, string>;

export const stages = ['draft', 'ready', 'doing', 'review', 'done'] as const;
export type TaskStage = (typeof stages)[number];
export const stageLabels: Record<TaskStage, string> = {
  draft: 'Draft', ready: 'Ready', doing: 'In progress', review: 'Review', done: 'Done',
};

const frontmatter = z.object({
  schema: z.literal(1),
  id: z.string(),
  title: z.string(),
  type: z.enum(['project', 'diagram', 'proposal', 'task', 'doc']),
  status: z.string().optional(),
});

const taskFields = frontmatter.extend({
  type: z.literal('task'),
  status: z.enum(stages),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  links: z.array(z.string()),
  depends_on: z.array(z.string()).default([]),
});

const proposalFields = frontmatter.extend({ author: z.string(), status: z.literal('open') });

const diagramNode = z.object({
  id: z.string(),
  type: z.enum(['external', 'service', 'queue']),
  text: z.string(),
  meta: z.object({ description: z.string().optional() }).optional(),
});

const diagramEdge = z.object({ id: z.string(), from: z.string(), to: z.string(), label: z.string().optional() });
const diagramSchema = z.object({
  version: z.literal(1), kind: z.literal('architecture'), direction: z.enum(['TB', 'LR']),
  nodes: z.array(diagramNode), edges: z.array(diagramEdge),
});

export type Diagram = z.infer<typeof diagramSchema>;
export type DiagramNode = z.infer<typeof diagramNode>;
export type Document = z.infer<typeof frontmatter> & { path: string; text: string; body: string };
export type Task = z.infer<typeof taskFields> & { acceptance: string[]; requirement: string };

function readMarkdown<T extends z.ZodType>(path: string, text: string, schema: T) {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error(`Missing fixture frontmatter in ${path}`);
  return { fields: schema.parse(parse(match[1])), path, text, body: text.slice(match[0].length).trim() };
}

export function markdownSections(body: string) {
  const [intro, ...sections] = body.split(/^## /m);
  return [
    ...(intro.trim() ? [{ title: '', text: intro.trim() }] : []),
    ...sections.map((section) => {
      const [title, ...lines] = section.split(/\r?\n/);
      return { title: title.trim(), text: lines.join('\n').trim() };
    }),
  ];
}

function readDiagram(body: string) {
  const block = /^```athena-diagram\r?\n([\s\S]*?)\r?\n```$/m.exec(body);
  if (!block) throw new Error('Missing diagram block in Northstar fixture');
  return diagramSchema.parse(parse(block[1]));
}

function readTask(path: string, text: string): Task {
  const { fields, body } = readMarkdown(path, text, taskFields);
  const sections = markdownSections(body);
  return {
    ...fields,
    requirement: sections.find(({ title }) => title === 'Requirements')?.text ?? '',
    acceptance: sections.find(({ title }) => title === 'Acceptance criteria')?.text
      .split('\n').filter((line) => line.startsWith('- ')).map((line) => line.slice(2)) ?? [],
  };
}

export function loadWorkspace(files: FixtureFiles) {
  const entries = Object.keys(fixtureFiles) as (keyof FixtureFiles)[];
  const documents = entries.filter((key) => key !== 'proposalDiagram').map((key): Document => {
    const { fields, ...document } = readMarkdown(fixtureFiles[key], files[key], frontmatter);
    return { ...fields, ...document };
  });
  const project = documents.find(({ type }) => type === 'project')!;
  const diagram = documents.find(({ type }) => type === 'diagram')!;
  const notes = documents.find(({ type }) => type === 'doc')!;
  const proposal = readMarkdown(fixtureFiles.proposal, files.proposal, proposalFields);
  const proposed = readMarkdown(fixtureFiles.proposalDiagram, files.proposalDiagram, frontmatter);
  const tasks = (['retry', 'contract', 'metrics'] as const).map((key) => readTask(fixtureFiles[key], files[key]));

  return {
    project, diagram, notes, documents, tasks,
    currentDiagram: readDiagram(diagram.body),
    proposedDiagram: readDiagram(proposed.body),
    linkedTask: tasks[0],
    proposal: { ...proposal.fields, sections: markdownSections(proposal.body) },
  };
}

export type Workspace = ReturnType<typeof loadWorkspace>;

export function addedElements(current: Diagram, proposed: Diagram) {
  const baseNodes = new Set(current.nodes.map(({ id }) => id));
  const baseEdges = new Set(current.edges.map(({ id }) => id));
  return {
    nodes: proposed.nodes.filter(({ id }) => !baseNodes.has(id)),
    edges: proposed.edges.filter(({ id }) => !baseEdges.has(id)),
  };
}

export function contextPack(workspace: Workspace, taskId: string, approved = false) {
  const task = workspace.tasks.find(({ id }) => id === taskId);
  if (!task) return null;

  const diagram = approved ? workspace.proposedDiagram : workspace.currentDiagram;
  const sections = [`# ${task.title}`, `Task: ${task.id}`];
  if (task.requirement) sections.push(`## Requirements\n\n${task.requirement}`);
  sections.push(`## Acceptance criteria\n\n${task.acceptance.map((item) => `- ${item}`).join('\n')}`);
  if (task.links.includes(workspace.diagram.id)) {
    const nodeNames = new Map(diagram.nodes.map(({ id, text }) => [id, text]));
    const routes = diagram.edges.map(({ from, to, label }) =>
      `- ${nodeNames.get(from)} → ${nodeNames.get(to)}${label ? ` (${label})` : ''}`);
    sections.push(`## ${workspace.diagram.title}\n\n${routes.join('\n')}`);
  }
  if (task.links.includes(workspace.notes.id)) sections.push(`## ${workspace.notes.title}\n\n${workspace.notes.body}`);
  return sections.join('\n\n');
}
