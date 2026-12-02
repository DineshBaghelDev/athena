import { z } from 'zod';
import { appendFrontmatterLinks, appendMarkdown, checkSchema, connectorPorts, diagramDiff, diagramNodeKinds, docId, documentLimit, documentMarkdown, editDiagramConnector, editDiagramNode, editFields, elementId, hashValue, makeMarkdown, nodeSides, readDiagram, readDocument, removeDiagramNode, replaceDiagram, replaceFrontmatterLinks, setDiagramModel, setDocumentMarkdown, setNodePositions, stages, type Diagram, type Source, type Task, type TaskStage, type Workspace } from './workspace.ts';
import { applyLayoutModel, editLayoutBlock, layoutCanContain, layoutDiff, layoutEdit, layoutMarkdown, layoutNodes, layoutTemplates, makeLayout, readLayout,
  replaceLayoutBlock, screenPlan, type LayoutDocument, type LayoutNode, type ScreenPlanTask } from './layout.ts';

export const actorName = z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u);
const titleText = z.string().trim().min(1).max(150);
const noteText = z.string().trim().min(1).max(6000);
const taskKey = { task: docId, base: hashValue };
const diagramKey = { target: docId, base: hashValue };
const coordinate = z.number().min(-100_000).max(100_000);
const proposalKey = { proposal: docId, base: hashValue, contentBase: hashValue.optional() };
const markdownInput = z.string().max(documentLimit);
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('approve'), ...proposalKey }),
  z.object({ type: z.literal('request-changes'), ...proposalKey, feedback: noteText }),
  z.object({ type: z.literal('ready'), ...taskKey }),
  z.object({ type: z.literal('claim'), ...taskKey }),
  z.object({ type: z.literal('release'), ...taskKey }),
  z.object({ type: z.literal('verify'), ...taskKey }),
  z.object({ type: z.literal('move-task'), ...taskKey, stage: z.enum(stages), before: docId.optional() }),
  z.object({ type: z.literal('record-run'), ...taskKey, summary: noteText, checks: z.array(checkSchema).min(1).max(100), before: docId.optional() }),
  z.object({
    type: z.literal('edit-node'), ...diagramKey, text: z.string().trim().min(1).max(300),
    node: elementId.optional(), connection: z.object({ anchor: elementId, side: z.enum(nodeSides) }).optional(),
    nodeKind: z.string().min(1).max(32).optional(),
    position: z.object({ x: coordinate, y: coordinate }).optional(),
  }),
  z.object({ type: z.literal('move-node'), ...diagramKey, node: elementId, x: coordinate, y: coordinate,
    preserve: z.array(z.object({ id: elementId, x: coordinate, y: coordinate })).max(1000).optional() }),
  z.object({ type: z.literal('remove-node'), ...diagramKey, node: elementId }),
  z.object({ type: z.literal('edit-connector'), ...diagramKey, change: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('add'), from: elementId, to: elementId, ports: connectorPorts }),
    z.object({ operation: z.literal('label'), edge: elementId, label: z.string().trim().max(300) }),
    z.object({ operation: z.literal('remove'), edge: elementId }),
  ]) }),
  z.object({ type: z.literal('restore-diagram'), ...diagramKey, text: z.string().min(1).max(300_000) }),
  z.object({ type: z.literal('create-doc'), title: titleText, markdown: markdownInput }),
  z.object({ type: z.literal('edit-doc'), ...diagramKey, title: titleText, markdown: markdownInput.optional() }),
  z.object({ type: z.literal('create-layout'), title: titleText, template: z.enum(layoutTemplates), brief: docId.optional() }),
  z.object({ type: z.literal('edit-layout'), ...diagramKey, change: layoutEdit }),
  z.object({ type: z.literal('describe-layout'), ...diagramKey, title: titleText, brief: docId.nullable() }),
  z.object({ type: z.literal('plan-layout'), ...diagramKey, node: elementId.optional() }),
  z.object({ type: z.literal('queue-layout'), ...diagramKey, tasks: z.array(z.object(taskKey)).min(1).max(60) }),
  z.object({
    type: z.literal('propose'), target: docId, base: hashValue, title: titleText, summary: noteText, task: docId.optional(),
    content: z.union([z.object({ text: z.string().min(1).max(300_000) }), z.object({ model: z.record(z.string(), z.unknown()) })]),
    plan: screenPlan.optional(),
  }),
  z.object({ type: z.literal('create-task'), title: titleText, requirements: z.string().trim().max(6000).default(''), acceptance: z.array(z.string().trim().min(1).max(1000)).min(1).max(40), diagram: docId.optional() }),
]);

export type Action = z.input<typeof actionSchema>;
export type Actor = { kind: 'human' | 'agent'; name: string };
export type Edit = { path: string; base: string | null; text: string };
export type WritePlan = { edits: Edit[]; id: string; guards?: Pick<Edit, 'path' | 'base'>[] };
export const human: Actor = { kind: 'human', name: 'Human' };

export class WorkspaceError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

function requireThat(condition: unknown, code: string, message: string): asserts condition {
  if (!condition) throw new WorkspaceError(code, message);
}

function set(doc: Source, text: string): Edit {
  return { path: doc.path, base: doc.hash, text };
}

function create(path: string, text: string): Edit {
  return { path, base: null, text };
}

function requireHash(doc: Source, base: string) {
  requireThat(doc.hash === base, 'stale_base', 'This file changed on disk. Review the latest version before trying again.');
}

function layoutRemoval(workspace: Workspace, layout: LayoutDocument, node: LayoutNode) {
  const refs = new Set([...layoutNodes(node)].map(({ id }) => layout.id + '#' + id));
  const tasks = workspace.tasks.filter((task) => task.links.some((link) => refs.has(link)));
  return { refs, tasks };
}

export function layoutRemovalTasks(workspace: Workspace, layout: LayoutDocument, node: LayoutNode) {
  return layoutRemoval(workspace, layout, node).tasks;
}

function requireDiagramElementsUnlinked(workspace: Workspace, diagramId: string, ids: string[]) {
  if (!ids.length) return;
  const refs = new Set(ids.map((id) => diagramId + '#' + id));
  requireThat(!workspace.tasks.some((task) => task.links.some((ref) => refs.has(ref))), 'validation_failed',
    'This change would remove a node or connector linked to a task.');
}

const priority = { urgent: 0, high: 1, medium: 2, low: 3 };

export function claimExpired(task: Task, now = Date.now()) {
  return !!task.claim && Date.parse(task.claim.expires) <= now;
}

export function availableToClaim(workspace: Workspace, task: Task, now = Date.now()) {
  const expired = claimExpired(task, now);
  const claimable = (task.status === 'ready' && (!task.claim || expired)) || (task.status === 'doing' && expired);
  return claimable && !blockedBy(workspace, task).length;
}

export function blockedBy(workspace: Workspace, task: Task) {
  return task.depends_on.filter((id) => workspace.tasks.find((entry) => entry.id === id)?.status !== 'done');
}

function scopePrefix(path: string) {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '');
  const wildcard = normalized.search(/[?*\[{(]/);
  return { path: wildcard < 0 ? normalized.replace(/\/$/, '') : normalized.slice(0, wildcard), glob: wildcard >= 0 };
}

function overlappingScope(first: string, second: string) {
  const a = scopePrefix(first);
  const b = scopePrefix(second);
  return a.path === b.path || (a.glob && b.path.startsWith(a.path)) || (b.glob && a.path.startsWith(b.path)) ||
    a.path.startsWith(b.path + '/') || b.path.startsWith(a.path + '/');
}

export function nextTask(workspace: Workspace, now = Date.now()) {
  const task = workspace.tasks.filter((candidate) => availableToClaim(workspace, candidate, now)).sort((a, b) =>
    priority[a.priority] - priority[b.priority] || a.order - b.order || a.id.localeCompare(b.id))[0];
  if (!task) return null;
  const warnings = workspace.tasks.flatMap((candidate) => {
    if (!candidate.claim || claimExpired(candidate, now) || candidate.id === task.id) return [];
    const paths = task.scope?.paths?.filter((path) => candidate.scope?.paths?.some((claimedPath) => overlappingScope(path, claimedPath)));
    return paths?.length ? [{ code: 'scope_conflict' as const, task: candidate.id, agent: candidate.claim.by, paths }] : [];
  });
  return { ...task, warnings: warnings.length ? warnings : undefined };
}

export function verificationSteps(task: Task) {
  return [...new Set([...task.acceptance, ...task.verify])];
}

export function latestRun(workspace: Workspace, task: string) {
  return workspace.runs.find((run) => run.task === task) ?? null;
}

export function canVerify(workspace: Workspace, task: Task) {
  const run = latestRun(workspace, task.id);
  return task.status === 'review' && run?.outcome === 'ready-for-review' && verificationSteps(task).every((step) =>
    run.verify.some((check) => check.step === step && check.result === 'passed'));
}

function readiness(workspace: Workspace, task: Task, approving?: string) {
  requireThat(task.title && task.acceptance.length, 'validation_failed', 'Add acceptance criteria before moving the task to Ready.');
  if (workspace.settings.task_rules?.require_scope) {
    requireThat(task.scope?.paths?.length, 'validation_failed', 'This workspace requires a file scope for Ready tasks.');
  }
  if (workspace.settings.task_rules?.require_requirement_link) {
    requireThat(task.links.some((ref) => workspace.documents.some((doc) => doc.id === ref.split('#')[0] && doc.type === 'doc')),
      'validation_failed', 'This workspace requires a link to a requirements document.');
  }
  const open = workspace.proposals.find((proposal) => proposal.id !== approving && proposal.status === 'open' && task.links.includes(proposal.id));
  requireThat(!open, 'proposal_required', 'Review the linked proposal before moving this task to Ready.');
  const visited = new Set<string>();
  function visit(id: string, chain: Set<string>) {
    requireThat(!chain.has(id), 'validation_failed', 'The task has a dependency cycle.');
    if (visited.has(id)) return;
    const entry = workspace.tasks.find((candidate) => candidate.id === id);
    requireThat(entry, 'validation_failed', 'The task depends on a missing task: ' + id);
    const next = new Set(chain).add(id);
    entry.depends_on.forEach((dependency) => visit(dependency, next));
    visited.add(id);
  }
  visit(task.id, new Set());
}

function checkActor(workspace: Workspace, action: Action, actor: Actor) {
  if (actor.kind === 'human') return;
  requireThat(workspace.settings.write_policy?.mode !== 'read-only', 'policy_denied', 'This workspace is read-only for agents.');
  requireThat(!['approve', 'request-changes', 'verify', 'ready', 'move-task'].includes(action.type), 'policy_denied', 'This decision belongs to a human reviewer.');
  requireThat(!['edit-node', 'move-node', 'remove-node', 'edit-connector', 'restore-diagram', 'create-doc', 'edit-doc', 'create-layout', 'edit-layout', 'describe-layout', 'plan-layout', 'queue-layout'].includes(action.type),
    'proposal_required', 'Agents submit design changes for human review.');
}

export function connectorProblem(diagram: Diagram, from: string, to: string) {
  if (from === to) return 'Choose a different box.';
  if (![from, to].every((id) => diagram.nodes.some((node) => node.id === id))) return 'A box in this connection no longer exists.';
  if (diagram.edges.some((edge) => edge.from === from && edge.to === to)) return 'These boxes are already connected in this direction.';
  return null;
}

function assertTaskMove(workspace: Workspace, task: Task, target: TaskStage, now: number) {
  if (task.status === target) return;
  if (target === 'ready') readiness(workspace, task);
  if (target === 'doing') {
    requireThat(task.status === 'review' ? !blockedBy(workspace, task).length : availableToClaim(workspace, task, now),
      'not_ready', 'Move an approved, unblocked task to In progress.');
  }
  if (target === 'review') throw new WorkspaceError('checks_required', 'Record passing checks before moving to Review.');
  if (target === 'done') requireThat(canVerify(workspace, task), 'validation_failed', 'Move a task to Done from Review after its checks pass.');
}

export function taskMoveProblem(workspace: Workspace, task: Task, target: TaskStage) {
  try {
    assertTaskMove(workspace, task, target, Date.now());
    return null;
  } catch (error) {
    if (error instanceof WorkspaceError) return { code: error.code, message: error.message };
    throw error;
  }
}

export function stageTasks(workspace: Workspace, stage: TaskStage) {
  return workspace.tasks.filter((task) => task.status === stage).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

function placeTask(workspace: Workspace, task: Task, stage: TaskStage, before: string | undefined, fields: Record<string, unknown>) {
  const column = stageTasks(workspace, stage);
  const siblings = column.filter(({ id }) => id !== task.id);
  const index = before === undefined ? siblings.length : siblings.findIndex(({ id }) => id === before);
  requireThat(index >= 0, 'stale_base', 'That drop target moved. Try dropping the card again.');
  if (task.status === stage && column[index]?.id === task.id) return [];

  const previous = siblings[index - 1]?.order;
  const next = siblings[index]?.order;
  const order = previous === undefined ? (next ?? 2000) - 1000 : next === undefined ? previous + 1000 : Math.floor((previous + next) / 2);
  if (Number.isSafeInteger(order) && (previous === undefined || previous < order) && (next === undefined || order < next)) {
    return [set(task, editFields(task.text, { ...fields, order }))];
  }

  siblings.splice(index, 0, task);
  return siblings.flatMap((entry, offset) => {
    const order = (offset + 1) * 1000;
    if (entry.id === task.id) return [set(task, editFields(task.text, { ...fields, order }))];
    return entry.order === order ? [] : [set(entry, editFields(entry.text, { order }))];
  });
}

function checkScreenPlan(screen: LayoutDocument, plan: ScreenPlanTask[]) {
  const known = new Set([...layoutNodes(screen.model.root)].map(({ id }) => id));
  const byKey = new Map(plan.map((task) => [task.key, task]));
  requireThat(byKey.size === plan.length, 'validation_failed', 'Give each task in the screen plan a unique key.');
  const resolved = new Set<string>();
  function visit(key: string, ancestors: string[]) {
    if (resolved.has(key)) return;
    const task = byKey.get(key);
    requireThat(task && !ancestors.includes(key), 'validation_failed', 'Use existing, acyclic task dependencies in the screen plan.');
    requireThat(task.blocks.every((id) => known.has(id)), 'validation_failed', 'A planned task references a missing layout block.');
    task.after.forEach((dep) => visit(dep, [...ancestors, key]));
    resolved.add(key);
  }
  plan.forEach(({ key }) => visit(key, []));
}

function plannedScreenWrites(workspace: Workspace, screen: LayoutDocument, plan: ScreenPlanTask[], nonce: string) {
  checkScreenPlan(screen, plan);
  const keys = new Map(plan.map(({ key }, index) => [key, 'task-' + nonce + '-' + (index + 1)]));
  const last = Math.max(0, ...workspace.tasks.filter(({ status }) => status === 'draft').map(({ order }) => order));
  return plan.map((task, index) => {
    const id = keys.get(task.key)!;
    const refs = [...new Set([...(task.blocks.length ? task.blocks.map((block) => screen.id + '#' + block) : [screen.id]), ...screen.links])];
    const body = [ ...(task.requirements ? ['## Requirements', task.requirements] : []),
      '## Acceptance criteria', task.acceptance.map((criterion) => '- ' + criterion.replace(/\r?\n/g, ' ')).join('\n') ].join('\n\n');
    return create('tasks/' + id + '.md', makeMarkdown({ schema: 1, id, type: 'task', title: task.title, status: 'draft', priority: 'medium',
      order: last + (index + 1) * 1000, links: refs, ...(task.after.length ? { depends_on: task.after.map((key) => keys.get(key)) } : {}),
      ...(task.paths.length ? { scope: { paths: task.paths } } : {}) }, body));
  });
}

export function planAction(workspace: Workspace, input: unknown, actor: Actor, now: number, nonce: string): WritePlan {
  const action = actionSchema.parse(input);
  checkActor(workspace, action, actor);
  const timestamp = new Date(now).toISOString();
  const claim = () => ({ by: actor.name, session: nonce, since: timestamp,
    expires: new Date(now + (workspace.settings.claims?.lease_minutes ?? 120) * 60_000).toISOString() });

  if (action.type === 'create-doc') {
    const id = 'doc-' + nonce;
    const text = makeMarkdown({ schema: 1, id, type: 'doc', title: action.title });
    return { id, edits: [create('docs/' + id + '.md', setDocumentMarkdown(text, action.markdown))] };
  }
  if (action.type === 'edit-doc') {
    const doc = workspace.documents.find(({ id, type }) => id === action.target && type === 'doc');
    requireThat(doc, 'not_found', 'That document could not be found.');
    requireHash(doc, action.base);
    let text = doc.title === action.title ? doc.text : editFields(doc.text, { title: action.title });
    if (action.markdown !== undefined && action.markdown !== documentMarkdown(doc.text)) text = setDocumentMarkdown(text, action.markdown);
    return { id: doc.id, edits: text === doc.text ? [] : [set(doc, text)] };
  }
  if (action.type === 'create-layout') {
    requireThat(!action.brief || workspace.documents.some(({ id, type }) => id === action.brief && type === 'doc'), 'not_found', 'The linked brief could not be found.');
    const id = 'layout-' + nonce;
    const text = makeMarkdown({ schema: 1, id, type: 'layout', title: action.title, ...(action.brief ? { links: [action.brief] } : {}) }, layoutMarkdown(makeLayout(action.template)));
    return { id, edits: [create('layouts/' + id + '.md', text)] };
  }
  if (action.type === 'edit-layout' || action.type === 'describe-layout' || action.type === 'plan-layout' || action.type === 'queue-layout') {
    const layout = workspace.layouts.find(({ id }) => id === action.target);
    requireThat(layout, 'not_found', 'That layout could not be found.');
    requireHash(layout, action.base);
    const nodes = [...layoutNodes(layout.model.root)];
    const linkedTasks = workspace.tasks.filter((task) => task.links.some((ref) => ref === layout.id || ref.startsWith(layout.id + '#')));
    if (action.type === 'describe-layout') {
      const docs = workspace.documents.filter(({ type }) => type === 'doc');
      requireThat(!action.brief || docs.some(({ id }) => id === action.brief), 'not_found', 'The linked brief could not be found.');
      const links = layout.links.filter((ref) => !docs.some(({ id }) => id === ref));
      if (action.brief) links.push(action.brief);
      const fields = { ...(layout.title === action.title ? {} : { title: action.title }),
        ...(JSON.stringify(links) === JSON.stringify(layout.links) ? {} : { links }) };
      return { id: layout.id, edits: Object.keys(fields).length ? [set(layout, editFields(layout.text, fields))] : [] };
    }
    if (action.type === 'queue-layout') {
      const unique = [...new Map(action.tasks.map((task) => [task.task, task])).values()];
      return { id: layout.id, guards: [{ path: layout.path, base: layout.hash }], edits: unique.map(({ task: id, base }) => {
        const task = linkedTasks.find((entry) => entry.id === id);
        requireThat(task?.status === 'draft', 'stale_base', 'A task changed. Review the draft tasks again.');
        requireHash(task, base);
        readiness(workspace, task);
        return set(task, editFields(task.text, { status: 'ready' }));
      }) };
    }
    if (action.type === 'plan-layout') {
      const selected = action.node ? nodes.find(({ id }) => id === action.node) : layout.model.root;
      requireThat(selected, 'not_found', 'That layout block could not be found.');
      const planned = (selected.id === layout.model.root.id ? selected.children ?? [] : [selected]).filter(({ type }) => type !== 'divider');
      requireThat(planned.length > 0, 'validation_failed', 'Add a block to the layout to plan its implementation.');
      const missing = planned.filter(({ id }) => !linkedTasks.some((task) => task.links.includes(layout.id + '#' + id)));
      requireThat(missing.length <= 60, 'validation_failed', 'Plan selected sections in smaller groups.');
      const maxOrder = Math.max(0, ...stageTasks(workspace, 'draft').map(({ order }) => order));
      return { id: layout.id, guards: [{ path: layout.path, base: layout.hash }], edits: missing.map((node, index) => {
        const id = 'task-' + nonce + '-' + (index + 1);
        const label = (node.label || node.type).replace(/\s+/g, ' ').trim();
        const ref = layout.id + '#' + node.id;
        const acceptance = [
          'The ' + label + ' matches the layout at the desktop and mobile review widths.',
          ...(node.note?.trim() ? node.note.trim().split(/\r?\n/).map((line) => line.trim()).filter(Boolean) : []),
          ...(node.navigate ? ['The ' + label + ' opens the linked screen when activated.'] : []),
          ...(node.states?.length ? ['The ' + label + ' handles these states: ' + node.states.join(', ') + '.'] : []),
        ];
        const body = '## Requirements\n\nImplement and verify the ' + label + ' in ' + layout.title + '. Use the layout block `' + ref + '` and its linked brief.\n\n## Acceptance criteria\n\n' + acceptance.map((item) => '- ' + item).join('\n');
        return create('tasks/' + id + '.md', makeMarkdown({ schema: 1, id, type: 'task', title: ('Build ' + label + ' · ' + layout.title).slice(0, 150),
          status: 'draft', order: maxOrder + (index + 1) * 1000, priority: 'medium', links: [...new Set([ref, ...layout.links])] }, body));
      }) };
    }
    const change = action.change;
    const nodeId = change.operation === 'add' ? change.parent : change.node;
    const target = nodes.find(({ id }) => id === nodeId);
    requireThat(target, 'not_found', 'That layout block could not be found.');
    if (change.operation === 'remove' || change.operation === 'move' || change.operation === 'relocate' || change.operation === 'add-beside') {
      requireThat(target !== layout.model.root, 'validation_failed', 'The screen frame stays in place.');
    }
    if (change.operation === 'add' || change.operation === 'add-beside') {
      requireThat(!change.direction || change.kind === 'container', 'validation_failed', 'Only sections have an arrangement.');
    }
    if (change.operation === 'add-beside') {
      const parent = nodes.find((node) => node.children?.some(({ id }) => id === target.id));
      requireThat(parent && layoutCanContain(parent), 'validation_failed', 'Place blocks beside siblings in a section or navigation block.');
    }
    if (change.operation === 'add' || change.operation === 'relocate') {
      const parent = change.operation === 'add' ? target : nodes.find(({ id }) => id === change.parent);
      requireThat(parent, 'not_found', 'That section could not be found.');
      requireThat(layoutCanContain(parent), 'validation_failed', 'Insert blocks into a section or navigation block.');
      const after = change.operation === 'add' ? change.after : undefined;
      requireThat(!(change.before && after), 'validation_failed', 'Choose one insertion point.');
      const anchor = change.before ?? after;
      requireThat(!anchor || parent.children?.some(({ id }) => id === anchor), 'stale_base', 'That insertion point moved.');
      if (change.operation === 'relocate') requireThat(![...layoutNodes(target)].some(({ id }) => id === parent.id),
        'validation_failed', 'A section cannot move into itself or one of its descendants.');
    }
    const taskEdits: Edit[] = [];
    if (change.operation === 'remove') {
      const { refs, tasks } = layoutRemoval(workspace, layout, target);
      if (!change.keepTasks) requireThat(!tasks.length, 'validation_failed', 'This block or one of its children is linked to a task.');
      else {
        const confirmed = new Map(change.keepTasks.map(({ task, base }) => [task, base]));
        requireThat(confirmed.size === change.keepTasks.length && confirmed.size === tasks.length &&
          tasks.every(({ id }) => confirmed.has(id)), 'stale_base', 'The linked tasks changed. Review them before removing this block.');
        for (const task of tasks) {
          requireHash(task, confirmed.get(task.id)!);
          try { taskEdits.push(set(task, replaceFrontmatterLinks(task.text, refs, layout.id))); }
          catch (error) { throw new WorkspaceError('validation_failed', error instanceof Error ? error.message : 'This task link could not be updated safely.'); }
        }
      }
    }
    if (change.operation === 'update' && change.fields.navigate) requireThat(workspace.layouts.some(({ id }) => id === change.fields.navigate), 'not_found', 'The destination screen could not be found.');
    const id = change.operation === 'add' || change.operation === 'add-beside' ? 'block-' + nonce : target.id;
    const text = editLayoutBlock(layout.text, layout.model, change, id);
    return { id, edits: text === layout.text ? [] : [set(layout, text), ...taskEdits] };
  }

  if (action.type === 'move-node' || action.type === 'remove-node' || action.type === 'restore-diagram') {
    const diagram = workspace.diagrams.find(({ id }) => id === action.target);
    requireThat(diagram, 'not_found', 'The diagram could not be found.');
    requireHash(diagram, action.base);
    if (action.type === 'move-node') {
      const nodes = new Map(diagram.model.nodes.map((node) => [node.id, node]));
      requireThat(nodes.has(action.node), 'not_found', 'The node could not be found.');
      const keep = [...new Map((action.preserve ?? []).map((entry) => [entry.id, entry])).values()]
        .filter(({ id }) => id !== action.node && nodes.get(id)?.meta?.athenaPlacement?.anchor === action.node &&
          !diagram.model.overrides?.some((entry) => entry.id === id && entry.pinned));
      const text = setNodePositions(diagram.text, [{ id: action.node, x: action.x, y: action.y }, ...keep]);
      return { id: action.node, edits: [set(diagram, text)] };
    }
    if (action.type === 'remove-node') {
      requireThat(diagram.model.nodes.some(({ id }) => id === action.node), 'not_found', 'The node could not be found.');
      const edges = diagram.model.edges.filter(({ from, to }) => from === action.node || to === action.node).map(({ id }) => id);
      requireDiagramElementsUnlinked(workspace, diagram.id, [action.node, ...edges]);
      try { return { id: action.node, edits: [set(diagram, removeDiagramNode(diagram.text, action.node))] }; }
      catch { throw new WorkspaceError('validation_failed', 'The node could not be removed safely. Check the diagram Markdown.'); }
    }
    const { doc } = readDocument({ path: diagram.path, hash: diagram.hash, text: action.text });
    requireThat(doc.id === diagram.id && doc.type === 'diagram', 'validation_failed', 'The history belongs to another diagram.');
    const { model } = readDiagram(doc);
    const remaining = new Set([...model.nodes, ...model.edges].map(({ id }) => id));
    requireDiagramElementsUnlinked(workspace, diagram.id, [...diagram.model.nodes, ...diagram.model.edges]
      .filter(({ id }) => !remaining.has(id)).map(({ id }) => id));
    return { id: diagram.id, edits: [set(diagram, replaceDiagram(diagram.text, doc.text))] };
  }

  if (action.type === 'edit-connector') {
    const diagram = workspace.diagrams.find(({ id }) => id === action.target);
    requireThat(diagram, 'not_found', 'The diagram could not be found.');
    requireHash(diagram, action.base);
    const change = action.change;
    if (change.operation === 'add') {
      const problem = connectorProblem(diagram.model, change.from, change.to);
      requireThat(!problem, 'validation_failed', problem ?? 'The boxes could not be connected.');
      const id = 'edge-' + nonce;
      return { id, edits: [set(diagram, editDiagramConnector(diagram.text,
        { add: { id, from: change.from, to: change.to, athenaPorts: change.ports } }))] };
    }
    const index = diagram.model.edges.findIndex(({ id }) => id === change.edge);
    requireThat(index >= 0, 'not_found', 'The connector no longer exists.');
    const label = change.operation === 'label' ? change.label : undefined;
    const edits = label !== undefined && (diagram.model.edges[index].label ?? '') === label ? [] :
      [set(diagram, editDiagramConnector(diagram.text, { index, label }))];
    return { id: change.edge, edits };
  }

  if (action.type === 'edit-node') {
    const diagram = workspace.diagrams.find(({ id }) => id === action.target);
    requireThat(diagram, 'not_found', 'The diagram could not be found.');
    requireHash(diagram, action.base);
    if (action.node) {
      const index = diagram.model.nodes.findIndex(({ id }) => id === action.node);
      requireThat(index >= 0, 'not_found', 'The node could not be found.');
      const text = diagram.model.nodes[index].text === action.text ? diagram.text : editDiagramNode(diagram.text, { index, text: action.text });
      return { id: action.node, edits: text === diagram.text ? [] : [set(diagram, text)] };
    }
    const connection = action.connection;
    requireThat(!connection || diagram.model.nodes.some(({ id }) => id === connection.anchor), 'not_found', 'The node to connect from could not be found.');
    const id = 'node-' + nonce;
    const kinds: readonly string[] = diagramNodeKinds[diagram.model.kind];
    const type = action.nodeKind ?? kinds[0];
    requireThat(kinds.includes(type), 'validation_failed', 'Choose a box type available for this diagram.');
    const text = editDiagramNode(diagram.text, {
      node: { id, text: action.text, type, ...(connection ? { meta: { athenaPlacement: connection } } : {}) },
      edge: connection ? { id: 'edge-' + nonce, from: connection.anchor, to: id } : undefined,
      position: action.position,
    });
    return { id, edits: [set(diagram, text)] };
  }

  if (action.type === 'create-task') {
    const id = 'task-' + nonce;
    const diagram = workspace.diagrams.find(({ id }) => id === action.diagram);
    requireThat(!action.diagram || diagram, 'not_found', 'The linked diagram could not be found.');
    const maxOrder = Math.max(0, ...workspace.tasks.filter(({ status }) => status === 'draft').map(({ order }) => order));
    const body = [
      ...(action.requirements ? ['## Requirements', action.requirements] : []),
      '## Acceptance criteria', action.acceptance.map((criterion) => '- ' + criterion.replace(/\r?\n/g, ' ')).join('\n'),
    ].join('\n\n');
    return { id, edits: [create('tasks/' + id + '.md', makeMarkdown({
      schema: 1, id, type: 'task', title: action.title, status: 'draft', order: maxOrder + 1000,
      priority: 'medium', links: diagram ? [diagram.id] : [],
    }, body))] };
  }

  if (action.type === 'propose') {
    const screen = workspace.layouts.find(({ id }) => id === action.target);
    const target = screen ?? workspace.diagrams.find(({ id }) => id === action.target);
    requireThat(target, 'not_found', 'That diagram or layout could not be found.');
    requireHash(target, action.base);
    requireThat(!action.plan?.length || screen, 'validation_failed', 'A screen plan must target a layout.');
    const text = 'text' in action.content ? action.content.text : screen ? applyLayoutModel(target.text, action.content.model) : setDiagramModel(target.text, action.content.model);
    const { doc } = readDocument({ path: target.path, text, hash: target.hash });
    requireThat(doc.id === target.id && doc.type === target.type, 'validation_failed', 'Keep the target ID and document type unchanged.');
    if (screen) checkScreenPlan(readLayout(doc), action.plan ?? []);
    else readDiagram(doc);
    const updated = screen ? ('text' in action.content ? replaceLayoutBlock(target.text, text) : text) : replaceDiagram(target.text, text);
    requireThat(updated !== target.text || action.plan?.length, 'validation_failed', 'Include a design or task change before submitting it for review.');
    const task = action.task ? workspace.tasks.find(({ id }) => id === action.task) : null;
    requireThat(!action.task || task, 'not_found', 'The linked task could not be found.');
    if (task) {
      requireThat(task.status === 'draft', 'invalid_status', 'Link the proposal to a Draft task.');
      requireThat(actor.kind === 'human' || !task.protected, 'proposal_required', 'A human must link this protected task.');
    }
    const id = 'prop-' + nonce;
    const path = 'proposals/' + id;
    const manifest = makeMarkdown({
      schema: 1, id, type: 'proposal', title: action.title, author: actor.name, status: 'open', created: timestamp,
      targets: [{ file: target.path, id: target.id, base: target.hash }],
      ...(action.plan?.length ? { plan: action.plan } : {}),
    }, '## Summary\n\n' + action.summary);
    return { id, edits: [
      create(path + '/base/' + target.path, target.text),
      create(path + '/files/' + target.path, screen ? updated : text),
      ...(task ? [set(task, appendFrontmatterLinks(task.text, [target.id, id]))] : []),
      create(path + '/proposal.md', manifest),
    ] };
  }

  if (action.type === 'approve' || action.type === 'request-changes') {
    const proposal = workspace.proposals.find(({ id }) => id === action.proposal);
    requireThat(proposal, 'not_found', 'The proposal could not be found.');
    requireHash(proposal, action.base);
    requireThat(proposal.status === 'open', 'invalid_status', 'This proposal already has a decision.');
    const reviewed = proposal.screen?.proposed ?? proposal.proposed;
    if (action.contentBase) requireThat(reviewed?.hash === action.contentBase, 'stale_base', 'The author changed the proposal. Review the latest version before deciding.');
    if (action.type === 'request-changes') {
      const text = appendMarkdown(editFields(proposal.text, { status: 'rejected' }), '## Review feedback\n\n' + action.feedback);
      return { id: proposal.id, edits: [set(proposal, text)] };
    }

    requireThat(action.contentBase, 'validation_failed', 'Review the proposed change before approving it.');
    const tasks = workspace.tasks.filter((task) => task.status === 'draft' && task.links.includes(proposal.id));
    tasks.forEach((task) => readiness(workspace, task, proposal.id));
    if (proposal.screen) {
      const { target, proposed } = proposal.screen;
      requireThat(proposed && !proposal.issue, 'stale_base', proposal.issue ?? 'The proposed layout is invalid.');
      const delta = layoutDiff(target.model, proposed.model);
      const removed = new Set(delta.removed.map(({ id }) => target.id + '#' + id));
      requireThat(!workspace.tasks.some((task) => task.links.some((link) => removed.has(link))), 'validation_failed', 'This plan would remove blocks that existing tasks reference.');
      const updated = replaceLayoutBlock(target.text, proposed.text);
      return { id: proposal.id, guards: [{ path: target.path, base: target.hash }, { path: proposed.path, base: proposed.hash }], edits: [
        ...(updated !== target.text ? [set(target, updated)] : []),
        ...plannedScreenWrites(workspace, { ...proposed, links: target.links }, proposal.plan, nonce),
        ...tasks.map((task) => set(task, editFields(task.text, { status: 'ready' }))),
        set(proposal, editFields(proposal.text, { status: 'accepted' })),
      ] };
    }
    requireThat(proposal.target && proposal.proposed && !proposal.issue, 'stale_base', proposal.issue ?? 'The proposal does not have a valid diagram.');
    const changes = diagramDiff(proposal.target.model, proposal.proposed.model);
    const outcome = (['nodes', 'edges'] as const).flatMap((category) =>
      (['added', 'removed', 'changed'] as const).flatMap((change) => changes[category][change].map(({ id }) => ({
        target: proposal.target!.id, element: id, change, decision: 'accepted',
      }))));
    const outcomeBlock = '```athena-review-outcome\n' + (outcome.length ? outcome.map((entry) => '- ' + JSON.stringify(entry)).join('\n') : '[]') + '\n```';
    return { id: proposal.id, guards: [{ path: proposal.proposed.path, base: proposal.proposed.hash }], edits: [
      set(proposal.target, replaceDiagram(proposal.target.text, proposal.proposed.text)),
      ...tasks.map((task) => set(task, editFields(task.text, { status: 'ready' }))),
      set(proposal, appendMarkdown(editFields(proposal.text, { status: 'accepted' }), outcomeBlock)),
    ] };
  }

  const task = workspace.tasks.find(({ id }) => id === action.task);
  requireThat(task, 'not_found', 'The task could not be found.');
  requireHash(task, action.base);
  requireThat(actor.kind === 'human' || !task.protected, 'proposal_required', 'A human must update this protected task.');
  const update = (fields: Record<string, unknown>): WritePlan => ({ id: task.id, edits: [set(task, editFields(task.text, fields))] });

  switch (action.type) {
    case 'move-task': {
      if (action.before === task.id) return { id: task.id, edits: [] };
      assertTaskMove(workspace, task, action.stage, now);
      const fields = task.status === action.stage ? {} : { status: action.stage, claim: action.stage === 'doing' ? claim() : null };
      return { id: task.id, edits: placeTask(workspace, task, action.stage, action.before, fields) };
    }
    case 'ready':
      requireThat(task.status === 'draft', 'invalid_status', 'The task must be in Draft.');
      readiness(workspace, task);
      return update({ status: 'ready' });
    case 'claim':
      requireThat(availableToClaim(workspace, task, now), 'not_ready', 'Only an unblocked Ready task or a task with an expired claim can be claimed.');
      return update({ status: 'doing', claim: claim() });
    case 'release':
      requireThat(task.status === 'doing' && task.claim, 'invalid_status', 'There is no active claim to release.');
      requireThat(actor.kind === 'human' || task.claim.by === actor.name, 'policy_denied', 'Only the claimant or a human can release this claim.');
      return update({ status: 'ready', claim: null });
    case 'verify':
      requireThat(canVerify(workspace, task), 'validation_failed', 'All required checks must pass in the latest run before verification.');
      return update({ status: 'done', claim: null });
    case 'record-run': {
      requireThat(task.status === 'doing' && task.claim, 'not_ready', 'Claim the task before recording a run.');
      requireThat(actor.kind === 'human' || (task.claim.by === actor.name && !claimExpired(task, now)),
        'policy_denied', 'A current claim is required to report results as an agent.');
      const results = new Map(action.checks.map((check) => [check.step, check.result]));
      requireThat(results.size === action.checks.length, 'validation_failed', 'Record each check once per run.');
      const passed = verificationSteps(task).every((step) => results.get(step) === 'passed') &&
        action.checks.every(({ result }) => result === 'passed');
      const id = 'run-' + nonce;
      const run = create('runs/' + id + '.md', makeMarkdown({
        schema: 1, id, type: 'run', title: 'Run: ' + task.title, task: task.id,
        agent: actor.name, started: task.claim.since, ended: timestamp,
        outcome: passed ? 'ready-for-review' : 'failed', verify: action.checks,
      }, action.summary));
      return { id, edits: [run, ...(passed ? placeTask(workspace, task, 'review', action.before, { status: 'review', claim: null }) : [])] };
    }
  }
}
