import { z } from 'zod';
import { appendFrontmatterLinks, appendMarkdown, checkSchema, connectorPorts, diagramDiff, diagramNodeKinds, docId, editDiagramConnector, editDiagramNode, editFields, elementId, hashValue, makeMarkdown, nodeSides, readDiagram, readDocument, replaceDiagram, setDiagramModel, setNodePositions, stages, type Diagram, type Source, type Task, type TaskStage, type Workspace } from './workspace.ts';

export const actorName = z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u);
const titleText = z.string().trim().min(1).max(150);
const noteText = z.string().trim().min(1).max(6000);
const taskKey = { task: docId, base: hashValue };
const diagramKey = { target: docId, base: hashValue };
const coordinate = z.number().min(-100_000).max(100_000);
const proposalKey = { proposal: docId, base: hashValue, contentBase: hashValue.optional() };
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
  z.object({ type: z.literal('edit-connector'), ...diagramKey, change: z.discriminatedUnion('operation', [
    z.object({ operation: z.literal('add'), from: elementId, to: elementId, ports: connectorPorts }),
    z.object({ operation: z.literal('label'), edge: elementId, label: z.string().trim().max(300) }),
    z.object({ operation: z.literal('remove'), edge: elementId }),
  ]) }),
  z.object({ type: z.literal('restore-diagram'), ...diagramKey, text: z.string().min(1).max(300_000) }),
  z.object({
    type: z.literal('propose'), target: docId, base: hashValue, title: titleText, summary: noteText, task: docId.optional(),
    content: z.union([z.object({ text: z.string().min(1).max(300_000) }), z.object({ model: z.record(z.string(), z.unknown()) })]),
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

export function nextTask(workspace: Workspace, now = Date.now()) {
  return workspace.tasks.filter((task) => availableToClaim(workspace, task, now)).sort((a, b) =>
    priority[a.priority] - priority[b.priority] || a.order - b.order || a.id.localeCompare(b.id))[0] ?? null;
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
  requireThat(!['edit-node', 'move-node', 'edit-connector', 'restore-diagram'].includes(action.type), 'proposal_required', 'Agents submit diagram edits through proposals.');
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

export function planAction(workspace: Workspace, input: unknown, actor: Actor, now: number, nonce: string): WritePlan {
  const action = actionSchema.parse(input);
  checkActor(workspace, action, actor);
  const timestamp = new Date(now).toISOString();
  const claim = () => ({ by: actor.name, session: nonce, since: timestamp,
    expires: new Date(now + (workspace.settings.claims?.lease_minutes ?? 120) * 60_000).toISOString() });

  if (action.type === 'move-node' || action.type === 'restore-diagram') {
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
    const { doc } = readDocument({ path: diagram.path, hash: diagram.hash, text: action.text });
    requireThat(doc.id === diagram.id && doc.type === 'diagram', 'validation_failed', 'The history belongs to another diagram.');
    readDiagram(doc);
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
    const target = workspace.diagrams.find(({ id }) => id === action.target);
    requireThat(target, 'not_found', 'The diagram could not be found.');
    requireHash(target, action.base);
    const text = 'text' in action.content ? action.content.text : setDiagramModel(target.text, action.content.model);
    const { doc } = readDocument({ path: target.path, text, hash: target.hash });
    requireThat(doc.id === target.id && doc.type === 'diagram', 'validation_failed', 'Keep the diagram ID and document type unchanged.');
    readDiagram(doc);
    requireThat(replaceDiagram(target.text, text) !== target.text, 'validation_failed', 'Change the diagram model before submitting a proposal.');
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
    }, '## Summary\n\n' + action.summary);
    return { id, edits: [
      create(path + '/base/' + target.path, target.text),
      create(path + '/files/' + target.path, text),
      ...(task ? [set(task, appendFrontmatterLinks(task.text, [target.id, id]))] : []),
      create(path + '/proposal.md', manifest),
    ] };
  }

  if (action.type === 'approve' || action.type === 'request-changes') {
    const proposal = workspace.proposals.find(({ id }) => id === action.proposal);
    requireThat(proposal, 'not_found', 'The proposal could not be found.');
    requireHash(proposal, action.base);
    requireThat(proposal.status === 'open', 'invalid_status', 'This proposal already has a decision.');
    if (action.contentBase) {
      requireThat(proposal.proposed?.hash === action.contentBase, 'stale_base', 'The author changed the proposal. Review the latest version before deciding.');
    }
    if (action.type === 'request-changes') {
      const text = appendMarkdown(editFields(proposal.text, { status: 'rejected' }), '## Review feedback\n\n' + action.feedback);
      return { id: proposal.id, edits: [set(proposal, text)] };
    }

    requireThat(proposal.target && proposal.proposed && !proposal.issue, 'stale_base', proposal.issue ?? 'The proposal does not have a valid diagram.');
    requireThat(action.contentBase, 'validation_failed', 'Review the proposed diagram before approving it.');
    const tasks = workspace.tasks.filter((task) => task.status === 'draft' && task.links.includes(proposal.id));
    tasks.forEach((task) => readiness(workspace, task, proposal.id));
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
