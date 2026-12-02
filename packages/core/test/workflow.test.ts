import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { diagramBox, diagramRanks, nearestBoxPosition, routeDiagramWire } from '../src/diagram-layout.ts';
import { appendFrontmatterLinks, contextPack, diagramDiff, editFields, loadWorkspace, makeMarkdown, readDiagram, readDocument, type Source } from '../src/workspace.ts';
import { human, nextTask, planAction, WorkspaceError } from '../src/workflow.ts';

const fileNames = [
  'project.md', 'diagrams/ingestion.md', 'proposals/prop-014/proposal.md',
  'proposals/prop-014/base/diagrams/ingestion.md', 'proposals/prop-014/files/diagrams/ingestion.md',
  'tasks/retry-routing.md', 'tasks/event-contract.md', 'tasks/retry-metrics.md', 'docs/pipeline.md',
];
const hash = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');
const files: Source[] = await Promise.all(fileNames.map(async (path) => {
  const url = new URL('../../../fixtures/projects/northstar/.athena/' + path, import.meta.url);
  const text = await readFile(url, 'utf8');
  return { path, text, hash: hash(text) };
}));
const fixture = () => loadWorkspace(files, 'test', 'northstar');
const agent = { kind: 'agent', name: 'Codex' } as const;

test('frontmatter edits preserve BOM, CRLF, comments, unknown fields and prose', () => {
  const before = '\uFEFF---\r\nschema: 1\r\nstatus: draft # gate\r\nunknown: { keep: true }\r\n---\r\n\r\nLeave this prose.\r\n';
  const after = editFields(before, { status: 'ready', claim: null });
  assert.equal(after, before.replace('draft # gate', 'ready # gate').replace('\r\n---\r\n\r\nLeave', '\r\nclaim: null\r\n---\r\n\r\nLeave'));
});

test('adding links keeps commented block and flow lists and replacing a block keeps the next field', () => {
  for (const list of ['links:\r\n  - doc-first # keep this\r\n  - doc-second', 'links: [doc-first, doc-second # keep this\r\n  ]']) {
    const original = '\uFEFF---\r\nschema: 1\r\nid: task-one\r\ntype: task\r\ntitle: One\r\n' + list +
      '\r\nclaim:\r\n  by: Alice\r\n  expires: 2026-12-01T10:00:00Z\r\nunknown: keep\r\n---\r\nBody.\r\n';
    const text = editFields(appendFrontmatterLinks(original, ['doc-first', 'prop-new']), { claim: null });
    const { raw } = readDocument({ path: 'tasks/one.md', hash: hash(text), text });
    assert.deepEqual((raw as { links: string[] }).links, ['doc-first', 'doc-second', 'prop-new']);
    assert.match(text, /# keep this/);
    assert.match(text, /\r\nunknown: keep\r\n---\r\nBody\./);
  }
});

test('the live workspace starts with a real proposal and no claimable task', () => {
  const ws = fixture();
  const proposal = ws.proposals[0];
  assert.equal(proposal.issue, null);
  assert.equal(nextTask(ws), null);
  const delta = diagramDiff(proposal.target!.model, proposal.proposed!.model);
  assert.deepEqual(delta.nodes.added.map(({ id }) => id), ['retry']);
  assert.equal(delta.edges.added.length, 2);
  assert.doesNotMatch(contextPack(ws, 'task-retry-routing')!, /Retry delivery/);
  assert.throws(() => planAction(ws, { type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposal.proposed!.hash },
    agent, Date.now(), 'test'), (error) => error instanceof WorkspaceError && error.code === 'policy_denied');
});

test('approval is blocked when the target or reviewed proposal bytes change', () => {
  const proposal = fixture().proposals[0];
  const input = { type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposal.proposed!.hash };
  const edited = files.map((file) => file.path === proposal.target?.path ? { ...file, text: file.text + '\nExternal edit.\n', hash: hash(file.text + '\nExternal edit.\n') } : file);
  assert.throws(() => planAction(loadWorkspace(edited, 'new', 'northstar'), input, human, Date.now(), 'test'),
    (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  const proposedEdited = files.map((file) => file.path === proposal.proposed?.path ? { ...file, hash: hash('edited proposed') } : file);
  assert.throws(() => planAction(loadWorkspace(proposedEdited, 'new', 'northstar'), input, human, Date.now(), 'test'),
    (error) => error instanceof WorkspaceError && error.code === 'stale_base');
});

test('board moves save sparse order and keep the proposal, dependency, and verification gates', () => {
  const ws = fixture();
  const draft = ws.tasks.find(({ id }) => id === 'task-retry-metrics')!;
  const linked = ws.tasks.find(({ id }) => id === 'task-retry-routing')!;
  const move = (task = draft, stage = task.status, before?: string) =>
    planAction(ws, { type: 'move-task', task: task.id, base: task.hash, stage, before }, human, Date.now(), 'drag');
  const ordered = move(draft, 'draft', linked.id);
  assert.equal(ordered.edits.length, 1);
  assert.match(ordered.edits[0].text, /^order: 0$/m);
  assert.match(move(draft, 'ready').edits[0].text, /^status: ready$/m);
  assert.throws(() => move(linked, 'ready'), (error) => error instanceof WorkspaceError && error.code === 'proposal_required');
  assert.throws(() => move(draft, 'doing'), (error) => error instanceof WorkspaceError && error.code === 'not_ready');
  assert.throws(() => move(draft, 'review'), (error) => error instanceof WorkspaceError && error.code === 'checks_required');
  assert.throws(() => move(draft, 'done'), (error) => error instanceof WorkspaceError && error.code === 'validation_failed');
});

test('connected add and rename edit only the diagram block and keep its YAML comments', () => {
  const initial = fixture().diagrams[0];
  const source = initial.text.replace('direction: LR', 'direction: LR # keep layout');
  const input = files.map((file) => file.path === initial.path ? { ...file, text: source, hash: hash(source) } : file);
  const ws = loadWorkspace(input, 'diagram', 'northstar');
  const base = ws.diagrams[0].hash;
  const add = { type: 'edit-node', target: initial.id, base, text: 'Delivery receipts', nodeKind: 'database',
    connection: { anchor: 'worker', side: 'right' }, position: { x: 560, y: 330 } };
  const edit = planAction(ws, add, human, Date.now(), 'receipt').edits[0];
  const { doc } = readDocument({ ...edit, hash: hash(edit.text) });
  const added = readDiagram(doc);
  assert.equal(added.model.nodes.at(-1)?.text, 'Delivery receipts');
  assert.equal(added.model.nodes.at(-1)?.type, 'database');
  assert.deepEqual(added.model.overrides?.at(-1), { id: 'node-receipt', pinned: true, x: 560, y: 330 });
  assert.deepEqual(added.model.nodes.at(-1)?.meta?.athenaPlacement, { anchor: 'worker', side: 'right' });
  assert.deepEqual(added.model.edges.at(-1), { id: 'edge-receipt', from: 'worker', to: 'node-receipt' });
  assert.match(edit.text, /# keep layout/);
  assert.match(edit.text, /How platform events reach the analytics pipeline\./);
  const updated = loadWorkspace(input.map((item) => item.path === edit.path ? doc : item), 'after', 'northstar');
  assert.throws(() => planAction(updated, add, human, Date.now(), 'again'), (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  const renamed = planAction(updated, { type: 'edit-node', target: doc.id, base: doc.hash, text: 'Receipts', node: 'node-receipt' }, human, Date.now(), 'rename');
  assert.match(renamed.edits[0].text, /text: Receipts/);
  assert.throws(() => planAction(ws, add, agent, Date.now(), 'agent'), (error) => error instanceof WorkspaceError && error.code === 'proposal_required');
  assert.throws(() => planAction(ws, { ...add, nodeKind: 'decision' }, human, Date.now(), 'invalid'),
    (error) => error instanceof WorkspaceError && error.code === 'validation_failed');
});

test('diagram placement and history preserve prose and reject a stale base', () => {
  const initial = fixture().diagrams[0];
  const source = initial.text.replace('direction: LR', 'direction: LR # retain comment');
  const load = (text: string) => loadWorkspace(files.map((file) => file.path === initial.path
    ? { ...file, text, hash: hash(text) } : file), 'position', 'northstar');
  const edit = { type: 'move-node', target: initial.id, node: 'worker', x: 140, y: 260, base: hash(source) };
  const moved = planAction(load(source), edit, human, Date.now(), 'move').edits[0].text;
  const current = load(moved);
  assert.deepEqual(current.diagrams[0].model.overrides?.find(({ id }) => id === 'worker'), { id: 'worker', x: 140, y: 260, pinned: true });
  assert.match(moved, /# retain comment/);
  assert.throws(() => planAction(current, edit, human, Date.now(), 'stale'), (error) => error instanceof WorkspaceError && error.code === 'stale_base');

  const withProse = moved + '\nAdditional prose.\n';
  const restore = { type: 'restore-diagram', target: initial.id, base: hash(withProse), text: source };
  assert.equal(planAction(load(withProse), restore, human, Date.now(), 'undo').edits[0].text, source + '\nAdditional prose.\n');
  assert.throws(() => planAction(load(withProse), restore, agent, Date.now(), 'agent'), (error) => error instanceof WorkspaceError && error.code === 'proposal_required');
});

test('deleting a diagram node removes its connectors and overrides in a guarded, undoable edit', () => {
  const target = 'diagram-delete';
  const original = '\uFEFF' + makeMarkdown({ schema: 1, id: target, type: 'diagram', title: 'Delete node' }, [
    'Unrelated graph prose.', '', '```athena-diagram', 'version: 1', 'kind: architecture', 'direction: LR # preserve direction',
    'nodes:', '  - {id: before, type: service, text: Before, custom: retained} # preserve node comment',
    '  - {id: center, type: service, text: Center}', '  - {id: after, type: service, text: After}',
    'edges:', '  - {id: inbound, from: before, to: center}', '  - {id: outbound, from: center, to: after}',
    '  - {id: independent, from: before, to: after} # preserve connector',
    'overrides:', '  - {id: center, x: 120, y: 180, pinned: true}', '  - {id: after, x: 320, y: 80, pinned: true} # preserve pin',
    '```', '', 'Closing graph prose.',
  ].join('\n')).replace(/\n/g, '\r\n');
  const load = (text: string, refs: string[] = []) => {
    const task = makeMarkdown({ schema: 1, id: 'task-delete-protection', type: 'task', title: 'Linked task', status: 'draft', links: refs },
      '## Acceptance criteria\n\n- Verify the linked element.');
    return loadWorkspace([files[0], { path: 'diagrams/delete.md', hash: hash(text), text },
      { path: 'tasks/delete-protection.md', hash: hash(task), text: task }], 'deletion', 'northstar');
  };
  const remove = { type: 'remove-node', target, node: 'center', base: hash(original) };
  const plan = planAction(load(original, [target, target + '#independent']), remove, human, 0, 'remove');
  assert.equal(plan.id, 'center');
  assert.equal(plan.edits.length, 1);
  const removed = plan.edits[0].text;
  const { model } = load(removed).diagrams[0];
  assert.deepEqual(model.nodes.map(({ id }) => id), ['before', 'after']);
  assert.deepEqual(model.edges.map(({ id }) => id), ['independent']);
  assert.deepEqual(model.overrides, [{ id: 'after', x: 320, y: 80, pinned: true }]);
  assert.match(removed, /^\uFEFF---\r\n/);
  assert(!removed.replaceAll('\r\n', '').includes('\n'));
  for (const text of ['Unrelated graph prose.', 'Closing graph prose.', '# preserve direction', '# preserve node comment',
    'custom: retained', '# preserve connector', '# preserve pin']) assert(removed.includes(text));

  assert.throws(() => planAction(load(removed), remove, human, 0, 'stale'),
    (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  assert.throws(() => planAction(load(original), remove, agent, 0, 'agent'),
    (error) => error instanceof WorkspaceError && error.code === 'proposal_required');
  for (const id of ['center', 'inbound', 'outbound']) {
    assert.throws(() => planAction(load(original, [target + '#' + id]), remove, human, 0, 'linked'), /linked to a task/);
  }

  const undo = { type: 'restore-diagram', target, base: hash(removed), text: original };
  assert.equal(planAction(load(removed), undo, human, 0, 'undo').edits[0].text, original);
  const redo = { ...undo, base: hash(original), text: removed };
  assert.equal(planAction(load(original), redo, human, 0, 'redo').edits[0].text, removed);
  assert.throws(() => planAction(load(original, [target + '#inbound']), redo, human, 0, 'linked-redo'), /linked to a task/);
});

test('automatic layout ranks use connections and also place disconnected cycles', () => {
  const diagram = fixture().diagrams[0].model;
  assert.deepEqual(diagramRanks({ ...diagram, nodes: [...diagram.nodes].reverse() }), [['producer'], ['api'], ['events'], ['worker']]);
  const extra = (id: string) => ({ id, text: id, type: 'service' });
  assert.deepEqual(diagramRanks({ ...diagram,
    nodes: [...diagram.nodes, extra('cycle-a'), extra('cycle-b')],
    edges: [...diagram.edges, { id: 'forward', from: 'cycle-a', to: 'cycle-b' }, { id: 'back', from: 'cycle-b', to: 'cycle-a' }],
  }), [['producer', 'cycle-a'], ['api', 'cycle-b'], ['events'], ['worker']]);
});

test('a drop stays near the pointer and a connector detours around an intervening box', () => {
  const pinned = [{ x: 0, y: 0 }, { x: 270, y: 0 }];
  assert.deepEqual(nearestBoxPosition({ x: 270, y: 12 }, pinned), { x: 270, y: 110 });
  const route = routeDiagramWire(pinned[0], 'right', { x: 540, y: 0 }, 'left', [pinned[1]]);
  assert.ok(route);
  const crossing = route.slice(1).filter((point, index) => Math.min(point.x, route[index].x) < 270 + diagramBox.width &&
    Math.max(point.x, route[index].x) > 270);
  assert.ok(crossing.length);
  assert.ok(crossing.every(({ y }) => y < 0 || y > diagramBox.height));
});

test('drawing, labeling, and deleting a connector uses a single guarded diagram edit', () => {
  const initial = fixture().diagrams[0];
  const source = '\uFEFF' + initial.text.replace('direction: LR', 'direction: LR # keep layout').replace(/\r?\n/g, '\r\n');
  const load = (text: string) => loadWorkspace(files.map((file) => file.path === initial.path
    ? { ...file, text, hash: hash(text) } : file), 'connector', 'northstar');
  const ws = load(source);
  const action = { type: 'edit-connector', target: initial.id, base: hash(source),
    change: { operation: 'add', from: 'events', to: 'api', ports: { from: 'left', to: 'right' } } };
  const added = planAction(ws, action, human, Date.now(), 'reverse');
  assert.equal(added.edits.length, 1);
  const text = added.edits[0].text;
  assert.match(text, /^\uFEFF---\r\n/);
  assert.match(text, /direction: LR # keep layout\r\n/);
  const updated = load(text);
  const model = updated.diagrams[0].model;
  assert.deepEqual(model.nodes, ws.diagrams[0].model.nodes);
  assert.deepEqual(diagramRanks(model), diagramRanks(ws.diagrams[0].model));
  assert.deepEqual(model.edges.at(-1), { id: added.id, from: 'events', to: 'api', athenaPorts: { from: 'left', to: 'right' } });

  const change = (operation: unknown, base = text) => planAction(load(base),
    { ...action, base: hash(base), change: operation }, human, Date.now(), 'update');
  assert.throws(() => change(action.change), /already connected/);
  assert.throws(() => change({ ...action.change, to: 'events' }), /different box/);
  assert.throws(() => change({ ...action.change, to: 'missing' }), /no longer exists/);
  assert.throws(() => planAction(updated, action, human, Date.now(), 'stale'), (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  assert.throws(() => planAction(ws, action, agent, Date.now(), 'agent'), (error) => error instanceof WorkspaceError && error.code === 'proposal_required');

  const labeled = change({ operation: 'label', edge: added.id, label: 'Feedback' }).edits[0].text;
  assert.equal(load(labeled).diagrams[0].model.edges.at(-1)?.label, 'Feedback');
  const cleared = change({ operation: 'label', edge: added.id, label: ' ' }, labeled).edits[0].text;
  assert.equal(load(cleared).diagrams[0].model.edges.at(-1)?.label, undefined);
  const removed = change({ operation: 'remove', edge: added.id }, labeled).edits[0].text;
  assert.deepEqual(load(removed).diagrams[0].model, ws.diagrams[0].model);
  const restored = planAction(load(removed), { type: 'restore-diagram', target: initial.id, base: hash(removed), text: labeled }, human, Date.now(), 'undo');
  assert.equal(restored.edits[0].text, labeled);
});

test('reciprocal connectors can use separate lanes even when both ports align', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 275, y: 0 };
  const outward = routeDiagramWire(a, 'right', b, 'left', []);
  const returning = routeDiagramWire(b, 'left', a, 'right', [], 18, true);
  assert.ok(outward?.every(({ y }) => y === diagramBox.height / 2));
  assert.ok(returning?.some(({ y }) => y !== diagramBox.height / 2));
});
