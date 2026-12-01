import { z } from 'zod';
import { appendFrontmatterLinks, appendMarkdown, checkSchema, diagramDiff, docId, editFields, hashValue, makeMarkdown, readDiagram, readDocument, replaceDiagram, setDiagramModel, type Source, type Task, type Workspace } from './workspace.ts';

export const actorName = z.string().trim().min(1).max(80).regex(/^[^\p{C}]+$/u);
const titleText = z.string().trim().min(1).max(150);
const noteText = z.string().trim().min(1).max(6000);
const taskKey = { task: docId, base: hashValue };
const proposalKey = { proposal: docId, base: hashValue, contentBase: hashValue.optional() };
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('approve'), ...proposalKey }),
  z.object({ type: z.literal('request-changes'), ...proposalKey, feedback: noteText }),
  z.object({ type: z.literal('ready'), ...taskKey }),
  z.object({ type: z.literal('claim'), ...taskKey }),
  z.object({ type: z.literal('release'), ...taskKey }),
  z.object({ type: z.literal('verify'), ...taskKey }),
  z.object({ type: z.literal('record-run'), ...taskKey, summary: noteText, checks: z.array(checkSchema).min(1).max(100) }),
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
  requireThat(task.status === 'draft', 'invalid_status', 'The task must be in Draft.');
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
  requireThat(!['approve', 'request-changes', 'verify', 'ready'].includes(action.type), 'policy_denied', 'This decision belongs to a human reviewer.');
}

export function planAction(workspace: Workspace, input: unknown, actor: Actor, now: number, nonce: string): WritePlan {
  const action = actionSchema.parse(input);
  checkActor(workspace, action, actor);
  const timestamp = new Date(now).toISOString();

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
    case 'ready':
      readiness(workspace, task);
      return update({ status: 'ready' });
    case 'claim':
      requireThat(availableToClaim(workspace, task, now), 'not_ready', 'Only an unblocked Ready task or a task with an expired claim can be claimed.');
      return update({ status: 'doing', claim: {
        by: actor.name, session: nonce, since: timestamp,
        expires: new Date(now + (workspace.settings.claims?.lease_minutes ?? 120) * 60_000).toISOString(),
      } });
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
      return { id, edits: [run, ...(passed ? update({ status: 'review', claim: null }).edits : [])] };
    }
  }
}
