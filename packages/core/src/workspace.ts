import { Document as YamlDocument, isMap, isNode, isScalar, isSeq, parse, parseDocument, stringify, visit } from 'yaml';
import { z } from 'zod';
import { docId, elementId, hashValue } from './identifiers.ts';
import { layoutContext, readLayout, screenPlan, type LayoutDocument } from './layout.ts';

export { docId, elementId, hashValue } from './identifiers.ts';

export const stages = ['draft', 'ready', 'doing', 'review', 'done'] as const;
export type TaskStage = (typeof stages)[number];
export const stageLabels: Record<TaskStage, string> = {
  draft: 'Draft', ready: 'Ready', doing: 'In progress', review: 'Review', done: 'Done',
};

export const nodeSides = ['left', 'right', 'top', 'bottom'] as const;
export type NodeSide = (typeof nodeSides)[number];
const docType = z.enum(['project', 'diagram', 'layout', 'proposal', 'task', 'doc', 'run', 'settings']);
const metadata = z.object({
  schema: z.literal(1),
  id: docId,
  title: z.string().trim().min(1).optional(),
  type: docType,
  status: z.string().optional(),
  links: z.array(z.string()).default([]),
  protected: z.boolean().default(false),
});

const claimSchema = z.object({ by: z.string(), session: z.string(), since: z.string(), expires: z.string() });
const taskMetadata = z.object({
  status: z.enum([...stages, 'backlog', 'in-progress']),
  priority: z.enum(['urgent', 'high', 'medium', 'low']).default('medium'),
  order: z.number().default(1000),
  links: z.array(z.string()).default([]),
  depends_on: z.array(docId).default([]),
  claim: claimSchema.nullable().optional(),
  scope: z.object({ paths: z.array(z.string()).optional(), branch: z.string().optional() }).optional(),
  verify: z.array(z.string()).default([]),
});
export const checkSchema = z.object({
  step: z.string().trim().min(1).max(1000),
  result: z.enum(['passed', 'failed', 'not-run']),
  excerpt: z.string().trim().max(3000).optional(),
});
const runMetadata = z.object({
  task: docId, agent: z.string(), ended: z.string(),
  outcome: z.enum(['ready-for-review', 'failed', 'blocked', 'partial']),
  verify: z.array(checkSchema).default([]),
});
const proposalMetadata = z.object({
  author: z.string().min(1),
  status: z.enum(['open', 'accepted', 'rejected', 'partial', 'superseded']),
  targets: z.array(z.object({ file: z.string(), id: docId, base: hashValue.nullable(), delete: z.boolean().optional() })).min(1),
  plan: screenPlan.default([]),
});
const settingsMetadata = z.object({
  write_policy: z.object({ mode: z.enum(['guarded', 'read-only', 'autopilot']) }).optional(),
  claims: z.object({ lease_minutes: z.number().int().positive().max(1440) }).optional(),
  task_rules: z.object({ require_scope: z.boolean().optional(), require_requirement_link: z.boolean().optional() }).optional(),
  context_pack: z.object({ token_budget: z.number().int().positive().max(100_000).optional() }).optional(),
});
const diagramNode = z.looseObject({
  id: elementId, type: z.string().min(1), text: z.string().trim().min(1).max(300),
  meta: z.looseObject({
    description: z.string().optional(),
    athenaPlacement: z.object({ anchor: elementId, side: z.enum(nodeSides) }).optional(),
  }).optional(),
});
export const connectorPorts = z.object({ from: z.enum(nodeSides), to: z.enum(nodeSides) });
const diagramEdge = z.looseObject({ id: elementId, from: elementId, to: elementId, label: z.string().optional(), athenaPorts: connectorPorts.optional() });
const diagramSchema = z.looseObject({
  version: z.literal(1), kind: z.enum(['architecture', 'flowchart', 'mindmap', 'state']),
  direction: z.enum(['TB', 'LR', 'radial']).default('LR'),
  nodes: z.array(diagramNode), edges: z.array(diagramEdge),
  overrides: z.array(z.looseObject({ id: elementId, x: z.number().optional(), y: z.number().optional(), pinned: z.boolean().optional() })).optional(),
}).superRefine((model, ctx) => {
  const nodes = new Set(model.nodes.map(({ id }) => id));
  const ids = new Set([...model.nodes, ...model.edges].map(({ id }) => id));
  if (ids.size !== model.nodes.length + model.edges.length) ctx.addIssue({ code: 'custom', message: 'Diagram element IDs must be unique' });
  if (model.edges.some(({ from, to }) => !nodes.has(from) || !nodes.has(to))) {
    ctx.addIssue({ code: 'custom', message: 'Diagram edges must point to existing nodes' });
  }
});

export type Diagram = z.infer<typeof diagramSchema>;
export type DiagramNode = z.infer<typeof diagramNode>;
export const diagramNodeKinds = {
  architecture: ['service', 'client', 'function', 'database', 'cache', 'queue', 'storage', 'external', 'actor', 'note'],
  flowchart: ['process', 'start', 'end', 'decision', 'io', 'database', 'subprocess', 'note'],
  mindmap: ['topic', 'note'],
  state: ['state', 'start', 'end', 'note'],
} as const satisfies Record<Diagram['kind'], readonly string[]>;
export type Check = z.infer<typeof checkSchema>;
export type Source = { path: string; text: string; hash: string };
export type Document = Omit<z.infer<typeof metadata>, 'title'> & Source & { title: string; body: string };
export type Task = Omit<z.infer<typeof taskMetadata>, 'status'> & Document & { status: TaskStage; acceptance: string[]; requirement: string };
export type DiagramDocument = Document & { model: Diagram; description: string };
export type Proposal = z.infer<typeof proposalMetadata> & Document & {
  target: DiagramDocument | null;
  proposed: DiagramDocument | null;
  original: DiagramDocument | null;
  screen?: { target: LayoutDocument; proposed: LayoutDocument | null; original: LayoutDocument | null };
  summary: string;
  feedback: string;
  issue: string | null;
};
export type Run = z.infer<typeof runMetadata> & Document;
export type Diagnostic = { path: string; message: string };
export type Workspace = {
  revision: string; directory: string;
  project: Document; documents: Document[]; tasks: Task[]; diagrams: DiagramDocument[]; layouts: LayoutDocument[];
  proposals: Proposal[]; runs: Run[]; diagnostics: Diagnostic[];
  settings: z.infer<typeof settingsMetadata>;
};

function frontSpan(text: string) {
  const match = /^(\uFEFF?---(\r?\n))([\s\S]*?)(\r?\n---(?:\r?\n|$))/.exec(text);
  if (!match) throw new Error('Missing YAML frontmatter');
  return { start: match[1].length, yaml: match[3], eol: match[2], end: match[0].length };
}

export function readDocument(source: Source) {
  const span = frontSpan(source.text);
  const raw: unknown = parse(span.yaml);
  const fields = metadata.parse(raw);
  const doc = { ...fields, title: fields.title ?? fields.id, ...source, body: source.text.slice(span.end).trim() };
  return { doc, raw };
}

export const documentLimit = 60_000;

export function documentMarkdown(text: string) {
  return text.slice(frontSpan(text).end).replace(/^\r?\n/, '').replace(/\r?\n$/, '').replace(/\r\n/g, '\n');
}

export function setDocumentMarkdown(text: string, markdown: string) {
  const span = frontSpan(text);
  const header = text.slice(0, span.end);
  if (!markdown) return header;
  const separator = header.endsWith(span.eol) ? span.eol : span.eol + span.eol;
  return header + separator + markdown.replace(/\r\n?|\n/g, span.eol) + span.eol;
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

function section(body: string, name: string) {
  return markdownSections(body).find(({ title }) => title.toLowerCase() === name.toLowerCase())?.text ?? '';
}

function diagramSpan(text: string) {
  const match = /^```athena-diagram[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*\r?$/m.exec(text);
  if (!match) throw new Error('Missing athena-diagram block');
  return { raw: match[1], begin: match.index + match[0].indexOf('\n') + 1, eol: match[0].includes('\r\n') ? '\r\n' : '\n', index: match.index };
}

export function readDiagram(doc: Document): DiagramDocument {
  const block = diagramSpan(doc.body);
  return { ...doc, model: diagramSchema.parse(parse(block.raw)), description: doc.body.slice(0, block.index).trim() };
}

export function replaceDiagram(text: string, proposed: string) {
  const current = diagramSpan(text);
  const next = diagramSpan(proposed).raw.replace(/\r?\n/g, current.eol);
  return text.slice(0, current.begin) + next + text.slice(current.begin + current.raw.length);
}

export function setDiagramModel(text: string, model: unknown) {
  const span = diagramSpan(text);
  const yaml = stringify(diagramSchema.parse(model)).trimEnd().replace(/\n/g, span.eol);
  return text.slice(0, span.begin) + yaml + text.slice(span.begin + span.raw.length);
}

type DiagramNodeEdit =
  | { index: number; text: string }
  | { node: DiagramNode; edge?: Diagram['edges'][number]; position?: { x: number; y: number } };

type DiagramYaml = ReturnType<typeof parseDocument>;

function updateDiagramBlock(text: string, mutate: (yaml: DiagramYaml) => void) {
  const span = diagramSpan(text);
  const yaml = parseDocument(span.raw);
  if (yaml.errors.length) throw new Error('Invalid diagram model');
  mutate(yaml);
  diagramSchema.parse(yaml.toJS());
  const model = yaml.toString({ lineWidth: 0 }).trimEnd().replace(/\n/g, span.eol);
  return text.slice(0, span.begin) + model + text.slice(span.begin + span.raw.length);
}

function appendDiagramEntry(yaml: DiagramYaml, key: string, entry: unknown) {
  const sequence = yaml.get(key, true);
  if (isSeq(sequence)) sequence.add(yaml.createNode(entry));
  else yaml.set(key, [entry]);
}

export function editDiagramNode(text: string, change: DiagramNodeEdit) {
  return updateDiagramBlock(text, (yaml) => {
    if ('index' in change) {
      const label = yaml.getIn(['nodes', change.index, 'text'], true);
      if (!isScalar(label)) throw new Error('Could not locate the node label');
      label.value = change.text;
      return;
    }
    appendDiagramEntry(yaml, 'nodes', change.node);
    if (change.edge) appendDiagramEntry(yaml, 'edges', change.edge);
    if (change.position) appendDiagramEntry(yaml, 'overrides', { id: change.node.id, pinned: true, ...change.position });
  });
}

export function removeDiagramNode(text: string, id: string) {
  return updateDiagramBlock(text, (yaml) => {
    const model = diagramSchema.parse(yaml.toJS());
    if (!model.nodes.some((node) => node.id === id)) throw new Error('The node could not be found.');

    function prune(key: 'nodes' | 'edges' | 'overrides', remove: boolean[]) {
      if (!remove.some(Boolean)) return;
      const sequence = yaml.get(key, true);
      if (!isSeq(sequence)) throw new Error('The diagram uses a shared YAML list that cannot be changed safely.');
      sequence.items = sequence.items.filter((_, index) => !remove[index]);
    }
    prune('nodes', model.nodes.map((node) => node.id === id));
    prune('edges', model.edges.map(({ from, to }) => from === id || to === id));
    prune('overrides', (model.overrides ?? []).map((entry) => entry.id === id));
  });
}

type DiagramConnectorEdit = { add: Diagram['edges'][number] } | { index: number; label?: string };

export function editDiagramConnector(text: string, change: DiagramConnectorEdit) {
  return updateDiagramBlock(text, (yaml) => {
    if ('add' in change) { appendDiagramEntry(yaml, 'edges', change.add); return; }
    const path = ['edges', change.index];
    if (change.label === undefined) { yaml.deleteIn(path); return; }
    const labelPath = [...path, 'label'];
    const label = yaml.getIn(labelPath, true);
    if (!change.label) yaml.deleteIn(labelPath);
    else if (isScalar(label)) label.value = change.label;
    else yaml.setIn(labelPath, change.label);
  });
}

export function setNodePositions(text: string, positions: { id: string; x: number; y: number }[]) {
  const span = diagramSpan(text);
  const yaml = parseDocument(span.raw);
  const model = diagramSchema.parse(yaml.toJS());
  for (const { id, x, y } of positions) {
    const index = model.overrides?.findIndex((entry) => entry.id === id) ?? -1;
    if (index === -1) {
      const existing = yaml.get('overrides', true);
      const entry = { id, x, y, pinned: true };
      if (isSeq(existing)) existing.add(yaml.createNode(entry));
      else yaml.set('overrides', [entry]);
    } else {
      for (const [key, value] of Object.entries({ x, y, pinned: true })) {
        const field = yaml.getIn(['overrides', index, key], true);
        if (isScalar(field)) field.value = value;
        else yaml.setIn(['overrides', index, key], value);
      }
    }
  }
  const modelText = yaml.toString({ lineWidth: 0 }).trimEnd().replace(/\n/g, span.eol);
  return text.slice(0, span.begin) + modelText + text.slice(span.begin + span.raw.length);
}

export function editFields(text: string, fields: Record<string, unknown>) {
  const span = frontSpan(text);
  const parsed = parseDocument(span.yaml);
  if (parsed.errors.length || !isMap(parsed.contents)) throw new Error('Invalid frontmatter');
  const map = parsed.contents;
  const yaml = span.yaml;
  const edits = Object.entries(fields).map(([key, value]) => {
    const encoded = stringify(value, { collectionStyle: 'flow', lineWidth: 0 }).trimEnd().replace(/\n/g, span.eol);
    const pair = map.items.find((item) => isScalar(item.key) && item.key.value === key);
    if (!pair) return { start: yaml.length, end: yaml.length, value: span.eol + key + ': ' + encoded };
    const node = map.get(key, true);
    if (!isNode(node) || !node.range) throw new Error('Could not locate the field ' + key);
    const [start, end] = node.range;
    const followingWhitespace = /(?:\r?\n[ \t]*)+$/.exec(yaml.slice(start, end))?.[0] ?? '';
    // A key with an empty value has no separating space at its zero-length scalar.
    return { start, end: end - followingWhitespace.length, value: (yaml[start - 1] === ':' ? ' ' : '') + encoded };
  });
  const updated = edits.sort((a, b) => b.start - a.start).reduce((value, edit) =>
    value.slice(0, edit.start) + edit.value + value.slice(edit.end), yaml);
  return text.slice(0, span.start) + updated + text.slice(span.start + yaml.length);
}

export function appendFrontmatterLinks(text: string, additions: string[]) {
  const span = frontSpan(text);
  const yaml = span.yaml;
  const parsed = parseDocument(yaml);
  if (parsed.errors.length || !isMap(parsed.contents)) throw new Error('Invalid frontmatter');
  const links = parsed.contents.get('links', true);
  if (!isSeq(links) || !links.range) return editFields(text, { links: additions });
  const existing = new Set(links.items.filter(isScalar).map((item) => item.value));
  const fresh = [...new Set(additions)].filter((link) => !existing.has(link)).map((link) => stringify(link, { lineWidth: 0 }).trimEnd());
  if (!fresh.length) return text;

  const last = links.items.at(-1);
  if (links.flow) {
    const close = links.range[1] - 1;
    if (!isNode(last) || !last.range) {
      const offset = span.start + close;
      return text.slice(0, offset) + fresh.join(', ') + text.slice(offset);
    }
    const end = last.range[1];
    const gap = yaml.slice(end, close);
    const comma = gap.replace(/#[^\n]*/g, '').includes(',') ? '' : ',';
    const spacing = /\s$/.test(gap) ? '' : ' ';
    return text.slice(0, span.start + end) + comma + gap + spacing + fresh.join(', ') + text.slice(span.start + close);
  }

  if (!isNode(last) || !last.range) throw new Error('Could not locate the links list');
  const start = yaml.lastIndexOf('\n', last.range[0] - 1) + 1;
  const indent = /^[ \t]*/.exec(yaml.slice(start))![0];
  const next = yaml.indexOf('\n', last.range[1]);
  const endOfLine = next < 0 ? yaml.length : (yaml[next - 1] === '\r' ? next - 1 : next);
  const insertion = fresh.map((link) => span.eol + indent + '- ' + link).join('');
  return text.slice(0, span.start + endOfLine) + insertion + text.slice(span.start + endOfLine);
}

export function replaceFrontmatterLinks(text: string, refs: ReadonlySet<string>, replacement: string) {
  const span = frontSpan(text);
  const parsed = parseDocument(span.yaml);
  if (parsed.errors.length || !isMap(parsed.contents)) throw new Error('Invalid frontmatter');
  const values = z.array(z.string()).parse(parsed.toJS().links);
  const removed = values.findIndex((value) => refs.has(value));
  if (removed < 0) return text;
  const existing = values.indexOf(replacement);
  const keep = existing < 0 ? removed : existing;
  const links: unknown = parsed.contents.get('links', true);
  if (!isSeq(links) || !links.range) {
    return editFields(text, { links: values.flatMap((value, index) => index === keep ? [replacement] : refs.has(value) ? [] : [value]) });
  }
  const changedNodes = new Set([links, ...links.items.filter((_, index) => refs.has(values[index]))]);
  visit(parsed, { Alias(_, alias, path) {
    if (!path.includes(links) && changedNodes.has(alias.resolve(parsed))) {
      throw new Error('A linked task uses YAML aliases outside its links list. Update the aliases before removing this block.');
    }
  } });
  if (existing < 0) {
    const item = links.items[keep];
    if (isScalar(item)) item.value = replacement;
    else {
      const updated = parsed.createNode(replacement);
      if (isNode(item)) { updated.commentBefore = item.commentBefore; updated.comment = item.comment; }
      links.items[keep] = updated;
    }
  }
  const [start, end, commentEnd] = links.range;
  const comments = links.items.flatMap((entry, index) => index !== keep && refs.has(values[index]) && isNode(entry)
    ? [entry.commentBefore, entry.comment].filter(Boolean) : []);
  const closingComments = links.comment?.split('\n') ?? [];
  const outerComment = /#([^\r\n]*)/.exec(span.yaml.slice(end, commentEnd))?.[1];
  if (outerComment !== undefined && closingComments.at(-1) === outerComment) closingComments.pop();
  comments.push(...closingComments);
  const retained = links.items[keep];
  if (comments.length && isNode(retained)) retained.commentBefore = [...comments, retained.commentBefore].filter(Boolean).join('\n');
  links.items = links.items.filter((_, index) => index === keep || !refs.has(values[index]));

  const indent = ' '.repeat(start - (span.yaml.lastIndexOf('\n', start - 1) + 1));
  const trailing = /(?:\r?\n[ \t]*)+$/.exec(span.yaml.slice(start, end))?.[0] ?? '';
  links.anchor = undefined;
  links.tag = undefined;
  links.commentBefore = undefined;
  links.comment = undefined;
  links.spaceBefore = false;
  const updated = new YamlDocument(links).toString({ lineWidth: 0, verifyAliasOrder: false }).trimEnd().replace(/\n/g, span.eol + indent);
  const updatedText = text.slice(0, span.start + start) + updated + trailing + text.slice(span.start + end);
  const after = parseDocument(frontSpan(updatedText).yaml);
  if (after.errors.length) throw new Error('The linked task frontmatter could not be updated safely.');
  after.toJS();
  return updatedText;
}

export function makeMarkdown(fields: Record<string, unknown>, body = '') {
  return '---\n' + stringify(fields) + '---\n' + (body ? '\n' + body.trim() + '\n' : '');
}

export function appendMarkdown(text: string, body: string) {
  const eol = frontSpan(text).eol;
  const separator = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
  return text + separator + body.replace(/\r?\n/g, eol) + eol;
}

function readTask(doc: Document, raw: unknown): Task {
  const fields = taskMetadata.parse(raw);
  const criteria = section(doc.body, 'Acceptance criteria');
  const bullets = criteria.split(/\r?\n/).flatMap((line) => {
    const bullet = /^(?:[-*+]|\d+\.)\s+(.+)$/.exec(line.trim());
    return bullet ? [bullet[1].trim()] : [];
  });
  const status = fields.status === 'backlog' ? 'draft' : fields.status === 'in-progress' ? 'doing' : fields.status;
  return { ...doc, ...fields, status, acceptance: bullets.length ? bullets : criteria ? [criteria] : [], requirement: section(doc.body, 'Requirements') };
}

function sourcePath(path: string) {
  return path === 'project.md' || path === 'settings.md' ||
    /^(?:(?:tasks|docs|diagrams|layouts|runs)\/.+\.md|proposals\/[^/]+\/proposal\.md)$/.test(path);
}

export function loadWorkspace(files: Source[], revision: string, directory: string, scanDiagnostics: Diagnostic[] = []): Workspace {
  const sources = new Map(files.map((source) => [source.path, source]));
  const diagnostics = [...scanDiagnostics];
  const documents: Document[] = [];
  const diagrams: DiagramDocument[] = [];
  const layouts: LayoutDocument[] = [];
  const tasks: Task[] = [];
  const runs: Run[] = [];
  const proposalDocs: { doc: Document; fields: z.infer<typeof proposalMetadata> }[] = [];
  let settings: Workspace['settings'] = {};

  for (const source of files) {
    if (!sourcePath(source.path)) continue;
    try {
      const { doc, raw } = readDocument(source);
      const location = doc.path.split('/')[0];
      const category: Record<Document['type'], string> = {
        project: 'project.md', settings: 'settings.md', diagram: 'diagrams', task: 'tasks',
        layout: 'layouts', proposal: 'proposals', doc: 'docs', run: 'runs',
      };
      if (location !== category[doc.type]) throw new Error('Document type does not match its workspace folder');
      if (documents.some(({ id }) => id === doc.id)) throw new Error('Duplicate ID: ' + doc.id);
      switch (doc.type) {
        case 'diagram': diagrams.push(readDiagram(doc)); break;
        case 'layout': layouts.push(readLayout(doc)); break;
        case 'task': tasks.push(readTask(doc, raw)); break;
        case 'run': runs.push({ ...doc, ...runMetadata.parse(raw) }); break;
        case 'proposal': proposalDocs.push({ doc, fields: proposalMetadata.parse(raw) }); break;
        case 'settings': settings = settingsMetadata.parse(raw); break;
      }
      documents.push(doc);
    } catch (error) {
      diagnostics.push({ path: source.path, message: error instanceof z.ZodError ? error.issues.map(({ message }) => message).join(', ') : String(error) });
    }
  }

  const project = documents.find(({ type }) => type === 'project');
  if (!project) throw new Error('The workspace needs a valid .athena/project.md');

  const proposals = proposalDocs.map(({ doc, fields }): Proposal => {
    const proposal = {
      ...doc, ...fields, summary: section(doc.body, 'Summary'),
      feedback: /^## Review feedback\r?\n([\s\S]*)$/m.exec(doc.body)?.[1].trim() ?? '',
      target: null, original: null, proposed: null, issue: null,
    };
    const [item] = fields.targets;
    const target = diagrams.find(({ id, path }) => id === item.id && path === item.file);
    const screen = layouts.find(({ id, path }) => id === item.id && path === item.file);
    if (fields.targets.length !== 1 || (!target && !screen) || item.delete) return { ...proposal, issue: 'This review requires one existing diagram or layout.' };
    const folder = doc.path.slice(0, doc.path.lastIndexOf('/'));
    if (screen) {
      const version = { target: screen, proposed: null as LayoutDocument | null, original: null as LayoutDocument | null };
      function edition(kind: 'files' | 'base') {
        const source = sources.get(folder + '/' + kind + '/' + item.file);
        if (!source) return null;
        const { doc } = readDocument(source);
        if (doc.type !== 'layout' || doc.id !== item.id) throw new Error('Proposal layout ID does not match its target');
        return readLayout(doc);
      }
      try {
        version.proposed = edition('files');
        version.original = edition('base');
        const issue = !version.proposed ? 'The proposed layout file is missing.' : version.original && version.original.hash !== item.base ? 'The saved proposal base does not match its recorded hash.' :
          fields.status === 'open' && screen.hash !== item.base ? 'The layout changed. Ask the agent to refresh its proposal against the current layout.' : null;
        return { ...proposal, screen: version, issue };
      } catch (error) { return { ...proposal, screen: version, issue: 'Invalid layout proposal: ' + String(error) }; }
    }
    if (!target) return { ...proposal, issue: 'The target could not be found.' };
    function edition(kind: 'files' | 'base') {
      const source = sources.get(folder + '/' + kind + '/' + item.file);
      if (!source) return null;
      const { doc } = readDocument(source);
      if (doc.type !== 'diagram' || doc.id !== item.id) throw new Error('Proposal diagram ID does not match its target');
      return readDiagram(doc);
    }
    try {
      const proposed = edition('files');
      if (!proposed) return { ...proposal, target, issue: 'The proposed diagram file is missing.' };
      const original = edition('base');
      if (original && original.hash !== item.base) return { ...proposal, target, proposed, issue: 'The saved proposal base does not match its recorded hash.' };
      if (fields.status === 'open' && target.hash !== item.base) {
        return { ...proposal, target, original, proposed, issue: 'The current diagram changed after this proposal was created. Ask the author to submit a proposal against the current version.' };
      }
      return { ...proposal, target, original, proposed };
    } catch (error) {
      return { ...proposal, target, issue: 'Invalid diagram proposal: ' + String(error) };
    }
  });

  return { revision, directory, project, documents, diagrams, layouts, tasks, proposals, settings, diagnostics,
    runs: runs.sort((a, b) => b.ended.localeCompare(a.ended) || b.id.localeCompare(a.id)) };
}

export function diagramDiff(current: Diagram, proposed: Diagram) {
  function diff<T extends { id: string }>(before: T[], after: T[]) {
    const old = new Map(before.map((entry) => [entry.id, entry]));
    const next = new Map(after.map((entry) => [entry.id, entry]));
    return {
      added: after.filter((entry) => !old.has(entry.id)),
      removed: before.filter((entry) => !next.has(entry.id)),
      changed: after.filter((entry) => {
        const prior = old.get(entry.id);
        return prior && stringify(prior, { sortMapEntries: true }) !== stringify(entry, { sortMapEntries: true });
      }),
    };
  }
  return { nodes: diff(current.nodes, proposed.nodes), edges: diff(current.edges, proposed.edges) };
}

export type ContextPackOptions = { tokenBudget?: number };

export function contextPack(workspace: Workspace, taskId: string, options: ContextPackOptions = {}) {
  const task = workspace.tasks.find(({ id }) => id === taskId);
  if (!task) return null;
  const tokenBudget = options.tokenBudget ?? workspace.settings.context_pack?.token_budget ?? 6_000;
  if (!Number.isInteger(tokenBudget) || tokenBudget < 1) throw new Error('Context pack token budget must be a positive integer.');
  const header = '# ' + task.title + '\n\nTask: ' + task.id;
  const required = ['## Acceptance criteria\n\n' + task.acceptance.map((item) => '- ' + item).join('\n')];
  const supplemental: string[] = [];
  if (task.requirement) supplemental.push('## Requirements\n\n' + task.requirement);
  if (task.depends_on.length) supplemental.push('## Dependencies\n\n' + task.depends_on.map((id) => {
    const dependency = workspace.tasks.find((entry) => entry.id === id);
    return '- ' + id + ': ' + (dependency ? dependency.title + ' — ' + dependency.status : 'missing task');
  }).join('\n'));
  if (task.verify.length) supplemental.push('## Verification instructions\n\n' + task.verify.map((item) => '- ' + item).join('\n'));
  if (task.scope?.paths?.length) supplemental.push('## Scope\n\n' + task.scope.paths.map((path) => '- ' + path).join('\n'));
  const latest = workspace.runs.find((run) => run.task === task.id);
  if (latest) supplemental.push('## Latest run\n\n' + latest.outcome + ' (' + latest.ended + '): ' + (latest.body || 'No run summary recorded.'));
  const referenced: { ref: string; section: string }[] = [];
  const docLinks = new Set<string>();
  for (const ref of task.links) {
    const [id, anchor] = ref.split('#');
    const diagram = workspace.diagrams.find((entry) => entry.id === id);
    if (diagram) {
      const nodes = new Map(diagram.model.nodes.map(({ id, text }) => [id, text]));
      const routes = diagram.model.edges.filter(({ from, to }) => !anchor || from === anchor || to === anchor)
        .map(({ from, to, label }) => '- ' + nodes.get(from) + ' → ' + nodes.get(to) + (label ? ' (' + label + ')' : ''));
      referenced.push({ ref, section: '## ' + diagram.title + (anchor && nodes.has(anchor) ? ' · ' + nodes.get(anchor) : '') + '\n\n' + routes.join('\n') });
    }
    const layout = workspace.layouts.find((entry) => entry.id === id);
    if (layout) {
      const excerpt = layoutContext(layout, anchor);
      if (excerpt) referenced.push({ ref, section: '## Screen · ' + layout.title + '\n\n' + excerpt });
      else referenced.push({ ref, section: '## Missing layout block\n\n' + ref });
      layout.links.forEach((link) => docLinks.add(link));
    }
    docLinks.add(ref);
  }
  for (const ref of docLinks) {
    const [id, anchor] = ref.split('#');
    const doc = workspace.documents.find((entry) => entry.id === id && entry.type === 'doc');
    if (!doc) {
      if (!workspace.diagrams.some((entry) => entry.id === id) && !workspace.layouts.some((entry) => entry.id === id)) referenced.push({ ref, section: '' });
      continue;
    }
    const body = anchor ? markdownSections(doc.body).find(({ title }) => title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') === anchor)?.text : doc.body;
    if (body) referenced.push({ ref, section: '## ' + doc.title + '\n\n' + body.slice(0, 8_000) + (body.length > 8_000 ? '\n\n[Excerpt — read ' + doc.path + ' for the full document.]' : '') });
    else if (anchor) referenced.push({ ref, section: '' });
  }
  const sections = [header, ...required, ...supplemental];
  const estimatedTokens = (text: string) => Math.ceil(text.length / 4);
  const addWithinBudget = (section: string) => {
    if (estimatedTokens([...sections, section].join('\n\n')) > tokenBudget) return false;
    sections.push(section);
    return true;
  };
  const omitted: string[] = [];
  for (const item of referenced) {
    if (!item.section || !addWithinBudget(item.section)) omitted.push(item.ref);
  }
  if (omitted.length) {
    sections.push('## Omitted references\n\n' + [...new Set(omitted)].map((ref) => '- ' + ref).join('\n') + '\n\nRead these project documents directly if needed.');
  }
  const coreTokens = estimatedTokens(sections.slice(0, 2 + supplemental.length).join('\n\n'));
  if (coreTokens > tokenBudget) sections.push('## Budget note\n\nCore task instructions use about ' + coreTokens + ' tokens, above the configured estimate of ' + tokenBudget + '. Acceptance and task status context were kept intact.');
  return sections.join('\n\n');
}
