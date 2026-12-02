import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { layoutArrangement, layoutMarkdown, layoutNodes, makeLayout, type LayoutNode, type LayoutSide, type LayoutViewport } from '../src/layout.ts';
import { human, layoutRemovalTasks, nextTask, planAction, type Actor } from '../src/workflow.ts';
import { contextPack, documentMarkdown, loadWorkspace, makeMarkdown, replaceFrontmatterLinks, type Source } from '../src/workspace.ts';

const digest = (text: string) => 'sha256:' + createHash('sha256').update(text).digest('hex');
const agent = { kind: 'agent', name: 'Coding agent' } as const;

function project(extra: Source[] = []) {
  const text = makeMarkdown({ schema: 1, id: 'project', type: 'project', title: 'Planning' });
  const files = new Map([['project.md', { path: 'project.md', hash: digest(text), text }], ...extra.map((source) => [source.path, source] as const)]);
  const current = () => loadWorkspace([...files.values()], 'test', 'planning');
  function apply(action: unknown, nonce: string, actor: Actor = human) {
    const plan = planAction(current(), action, actor, Date.now(), nonce);
    for (const { path, text } of plan.edits) files.set(path, { path, text, hash: digest(text) });
    return plan.id;
  }
  return { current, apply };
}

test('a document edits only requested Markdown bytes and rejects stale writes', () => {
  const path = 'docs/existing.md';
  const text = '\uFEFF---\r\nschema: 1\r\nid: doc-existing\r\ntype: doc\r\ntitle: Old # comment\r\nunknown: untouched\r\n---\r\n\r\n    leading code\r\n\r\nTwo trailing spaces  \r\n';
  const { current, apply } = project([{ path, text, hash: digest(text) }]);
  const action = { type: 'edit-doc', target: 'doc-existing', base: digest(text), title: 'New' };
  assert.throws(() => apply(action, 'agent', agent), /human review/);
  apply(action, 'rename');
  const note = current().documents.find(({ id }) => id === action.target)!;
  assert.equal(note.text, text.replace('title: Old', 'title: New'));
  assert.throws(() => apply(action, 'stale'), /changed/);
  apply({ ...action, base: note.hash, markdown: '    updated code\n\nLine break  ' }, 'body');
  const changed = current().documents.find(({ id }) => id === action.target)!;
  assert.equal(documentMarkdown(changed.text), '    updated code\n\nLine break  ');
  assert.match(changed.text, /unknown: untouched\r\n---\r\n\r\n    updated code/);
});

test('a visual plan gates tasks until approval, scopes context, and respects dependency and verification checks', () => {
  const { current, apply } = project();
  const brief = apply({ type: 'create-doc', title: 'Accounts brief', markdown: 'Members can view their billing status.' }, 'brief');
  apply({ type: 'create-doc', title: 'Unrelated brief', markdown: 'Other work stays out of the context pack.' }, 'unrelated');
  const target = apply({ type: 'create-layout', title: 'Account screen', template: 'blank', brief }, 'account');
  const layout = current().layouts[0];
  const model = { ...layout.model, root: { ...layout.model.root, children: [
    { id: 'invoice', type: 'card', label: 'Billing summary', states: ['loading', 'empty'], note: 'Show total and payment status.' },
    { id: 'payment', type: 'button', label: 'Update payment' },
  ] } };
  const draft = { type: 'propose', target, base: layout.hash, title: 'Plan billing', summary: 'Show billing status and make payment details editable.',
    content: { model }, plan: [
      { key: 'summary', title: 'Build billing summary', blocks: ['invoice'], acceptance: ['Show the billing total.'] },
      { key: 'payment', title: 'Add payment action', blocks: ['payment'], after: ['summary'], acceptance: ['Open the payment form.'] },
    ] };
  assert.throws(() => apply({ ...draft, plan: [{ ...draft.plan[0], blocks: ['missing'] }] }, 'bad', agent), /missing layout block/);
  const proposalId = apply(draft, 'submitted', agent);
  const pending = current().proposals[0];
  assert.equal(pending.plan.length, 2);
  assert.equal(current().tasks.length, 0);
  assert.equal(current().layouts[0].model.root.children?.length, 0);
  apply({ type: 'approve', proposal: proposalId, base: pending.hash, contentBase: pending.screen?.proposed?.hash }, 'applied');
  const approved = current();
  assert.deepEqual([...layoutNodes(approved.layouts[0].model.root)].map(({ id }) => id), ['root', 'invoice', 'payment']);
  const task = approved.tasks.find(({ title }) => title === 'Build billing summary')!;
  const followup = approved.tasks.find(({ title }) => title === 'Add payment action')!;
  assert.deepEqual(followup.depends_on, [task.id]);
  const context = contextPack(approved, task.id)!;
  assert.match(context, /Billing summary.*loading, empty/);
  assert.match(context, /Members can view/);
  assert.doesNotMatch(context, /Update payment|Other work/);
  assert.equal(nextTask(approved), null);
  apply({ type: 'queue-layout', target, base: approved.layouts[0].hash, tasks: approved.tasks.map(({ id, hash }) => ({ task: id, base: hash })) }, 'queue');
  const ready = nextTask(current())!;
  assert.equal(ready.id, task.id);
  apply({ type: 'claim', task: ready.id, base: ready.hash }, 'claim', agent);
  const doing = current().tasks.find(({ id }) => id === task.id)!;
  apply({ type: 'record-run', task: doing.id, base: doing.hash, summary: 'Checked the recorded criteria.', checks: [{ step: 'Show the billing total.', result: 'passed' }] }, 'run', agent);
  const review = current().tasks.find(({ id }) => id === task.id)!;
  assert.equal(review.status, 'review');
  assert.equal(nextTask(current()), null);
  apply({ type: 'verify', task: review.id, base: review.hash }, 'verify');
  assert.equal(nextTask(current())?.id, followup.id);
});

test('task generation is repeatable without duplicating already planned layout blocks', () => {
  const { apply, current } = project();
  const target = apply({ type: 'create-layout', title: 'Overview', template: 'dashboard' }, 'dashboard');
  const initial = current().layouts[0];
  apply({ type: 'edit-layout', target, base: initial.hash, change: { operation: 'add', kind: 'heading', parent: 'dashboard', after: 'page-title' } }, 'heading');
  const layout = current().layouts[0];
  const dashboard = layout.model.root.children?.find(({ id }) => id === 'dashboard');
  assert.equal(dashboard?.children?.[1].id, 'block-heading');
  const action = { type: 'plan-layout', target, base: layout.hash, node: 'dashboard' };
  apply(action, 'plan');
  apply(action, 'retry');
  assert.equal(current().tasks.length, 1);
  assert.throws(() => apply({ type: 'edit-layout', target, base: layout.hash, change: { operation: 'remove', node: 'dashboard' } }, 'remove'), /linked to a task/);
});

test('directional insertion keeps the anchor and existing siblings in their relative order', () => {
  const id = 'layout-directional';
  const source = '\uFEFF' + makeMarkdown({ schema: 1, id, type: 'layout', title: 'Directions' }, [
    'Unrelated screen prose.', '', '```athena-layout', 'version: 1', 'root:', '  id: root', '  type: container',
    '  direction: grid', '  columns: 3', '  justify: space-around # existing authored value', '  children:',
    '    - {id: beginning, type: heading}', '    - id: anchor', '      type: card', '      label: Anchor # anchor note',
    '      extension: preserved', '    - {id: ending, type: heading}', '```', '', 'Closing prose.',
  ].join('\n')).replace(/\n/g, '\r\n');
  const { current, apply } = project([{ path: 'layouts/' + id + '.md', text: source, hash: digest(source) }]);
  const initial = current().layouts[0];
  const layout = () => current().layouts[0];
  const node = (id: string) => [...layoutNodes(layout().model.root)].find((block) => block.id === id)!;
  const ids = (parent: LayoutNode) => parent.children?.map(({ id }) => id);
  const add = (side: LayoutSide, nonce: string, viewport: LayoutViewport = 'desktop') =>
    apply({ type: 'edit-layout', target: id, base: layout().hash,
      change: { operation: 'add-beside', node: 'anchor', side, kind: 'text', viewport } }, nonce);
  const invalid = { type: 'edit-layout', target: id, base: initial.hash,
    change: { operation: 'add-beside', node: 'root', side: 'left', kind: 'text', viewport: 'desktop' } };
  assert.throws(() => apply(invalid, 'invalid-root'), /screen frame/);
  assert.throws(() => apply({ ...invalid, change: { ...invalid.change, node: 'anchor', direction: 'grid' } }, 'invalid-kind'), /Only sections/);
  assert.throws(() => apply({ ...invalid, change: { ...invalid.change, node: 'anchor' } }, 'agent-attempt', agent), /human review/);
  assert.equal(add('left', 'west'), 'block-west');
  assert.deepEqual(ids(layout().model.root), ['beginning', 'block-west-group', 'ending']);
  assert.deepEqual(ids(node('block-west-group')), ['block-west', 'anchor']);
  assert.equal(layoutArrangement(node('block-west-group'), 'desktop'), 'row');
  assert.throws(() => apply({ ...invalid, change: { ...invalid.change, node: 'anchor' } }, 'stale'), /changed on disk/);

  assert.equal(add('right', 'east'), 'block-east');
  assert.deepEqual(ids(node('block-west-group')), ['block-west', 'anchor', 'block-east']);
  assert.equal(add('top', 'north'), 'block-north');
  assert.deepEqual(ids(node('block-west-group')), ['block-west', 'block-north-group', 'block-east']);
  assert.deepEqual(ids(node('block-north-group')), ['block-north', 'anchor']);
  assert.equal(add('bottom', 'south'), 'block-south');
  assert.deepEqual(ids(node('block-north-group')), ['block-north', 'anchor', 'block-south']);

  assert.equal(add('right', 'phone', 'mobile'), 'block-phone');
  const phoneGroup = node('block-phone-group');
  assert.equal(layoutArrangement(phoneGroup, 'mobile'), 'row');
  assert.deepEqual(ids(phoneGroup), ['anchor', 'block-phone']);
  assert.deepEqual(ids(node('block-north-group')), ['block-north', 'block-phone-group', 'block-south']);
  assert.deepEqual(ids(layout().model.root), ['beginning', 'block-west-group', 'ending']);
  assert.equal(layout().model.root.direction, 'grid');
  assert.equal(layout().model.root.columns, 3);
  const saved = layout().text;
  assert.equal(saved.charAt(0), '\uFEFF');
  assert(!saved.replaceAll('\r\n', '').includes('\n'));
  assert.match(saved, /label: Anchor # anchor note\r\n\s+extension: preserved/);
  assert.match(saved, /justify: space-around # existing authored value/);
  assert.match(saved, /Unrelated screen prose\./);
  assert.match(saved, /Closing prose\./);
});

test('directional insertion reorients a single-child container only where needed and alignment can be cleared', () => {
  const { current, apply } = project();
  const target = apply({ type: 'create-layout', title: 'Device layout', template: 'blank' }, 'device');
  const edit = (change: unknown, nonce: string) =>
    apply({ type: 'edit-layout', target, base: current().layouts[0].hash, change }, nonce);
  const root = () => current().layouts[0].model.root;
  const card = edit({ operation: 'add', parent: 'root', kind: 'card' }, 'card');
  const adjacent = edit({ operation: 'add-beside', node: card, side: 'left', kind: 'container', direction: 'grid', viewport: 'mobile' }, 'adjacent');
  assert.deepEqual(root().children?.map(({ id }) => id), [adjacent, card]);
  assert.equal(root().children?.[0]?.direction, 'grid');
  assert.equal(layoutArrangement(root(), 'mobile'), 'row');
  assert.equal(layoutArrangement(root(), 'desktop'), 'column');

  edit({ operation: 'update', node: 'root', fields: { align: 'center', justify: 'space-between' } }, 'align-root');
  edit({ operation: 'update', node: card, fields: { alignSelf: 'end', alignY: 'center' } }, 'align-card');
  assert.equal(root().align, 'center');
  assert.equal(root().justify, 'space-between');
  assert.equal(root().children?.[1]?.alignSelf, 'end');
  assert.equal(root().children?.[1]?.alignY, 'center');
  assert.throws(() => edit({ operation: 'update', node: card, fields: { alignSelf: 'baseline' } }, 'invalid-alignment'));
  edit({ operation: 'update', node: 'root', fields: {}, clear: ['align', 'justify'] }, 'clear-root');
  edit({ operation: 'update', node: card, fields: {}, clear: ['alignY'] }, 'clear-vertical');
  assert.equal(root().children?.[1]?.alignY, undefined);
  assert.equal(root().children?.[1]?.alignSelf, 'end');
  edit({ operation: 'update', node: card, fields: {}, clear: ['alignSelf'] }, 'clear-card');
  assert.equal(root().align, undefined);
  assert.equal(root().justify, undefined);
  assert.equal(root().children?.[1]?.alignSelf, undefined);
  assert.equal(layoutArrangement(root(), 'mobile'), 'row');
});

test('layout placement preserves subtrees and rejects invalid or stale destinations', () => {
  const path = 'layouts/layout-composer.md';
  const text = '\uFEFF' + makeMarkdown({ schema: 1, id: 'layout-composer', type: 'layout', title: 'Compose' }, [
    'Opening notes.', '', '```athena-layout', 'version: 1', 'root:', '  id: root', '  type: container', '  children:',
    '    - id: controls', '      type: container', '      label: Controls # shared actions', '      children:',
    '        - id: submit', '          type: button', '          label: Save # preserve me', '          custom_extension: preserved',
    '    - {id: details, type: container, label: Details}', '```', '', 'Closing notes.',
  ].join('\n')).replace(/\n/g, '\r\n');
  const { current, apply } = project([{ path, text, hash: digest(text) }]);
  const layout = () => current().layouts[0];
  const edit = (change: unknown, nonce = 'edit', base = layout().hash) =>
    apply({ type: 'edit-layout', target: layout().id, base, change }, nonce);
  const move = { operation: 'relocate', node: 'controls', parent: 'details' } as const;

  assert.throws(() => edit({ ...move, parent: 'controls' }), /itself/);
  assert.throws(() => edit({ ...move, parent: 'submit' }), /into a section/);
  assert.throws(() => edit({ ...move, before: 'submit' }), /insertion point moved/);
  assert.throws(() => edit({ ...move, node: 'root' }), /itself|stays in place/);
  assert.equal(layout().text, text);

  const base = layout().hash;
  edit(move);
  assert.throws(() => edit(move, 'stale', base), /changed/);
  const moved = layout();
  assert.deepEqual([...layoutNodes(moved.model.root)].map(({ id }) => id), ['root', 'details', 'controls', 'submit']);
  assert.equal(moved.text.charCodeAt(0), 0xFEFF);
  assert.equal(moved.text.replaceAll('\r\n', '').includes('\n'), false);
  assert.match(moved.text, /Opening notes\.\r\n\r\n```athena-layout/);
  assert.match(moved.text, /Controls,? # shared actions[\s\S]*Save,? # preserve me\r\n\s+custom_extension: preserved/);
  assert.match(moved.text, /```\r\n\r\nClosing notes\./);
  assert.throws(() => edit({ ...move, node: 'details', parent: 'controls' }), /descendants/);

  edit({ operation: 'add', parent: 'controls', before: 'submit', kind: 'input' }, 'email');
  edit({ operation: 'relocate', node: 'submit', parent: 'controls', before: 'block-email' });
  assert.deepEqual([...layoutNodes(layout().model.root)].map(({ id }) => id), ['root', 'details', 'controls', 'submit', 'block-email']);
  const beforeNoop = layout().text;
  edit({ operation: 'relocate', node: 'submit', parent: 'controls', before: 'block-email' });
  assert.equal(layout().text, beforeNoop);

  edit({ operation: 'update', node: 'submit', fields: { width: 142, height: 50 } });
  const resized = [...layoutNodes(layout().model.root)].find(({ id }) => id === 'submit');
  assert.equal(resized?.width, 142);
  assert.equal(resized?.height, 50);
  edit({ operation: 'update', node: 'submit', fields: {}, clear: ['height'] });
  assert.equal([...layoutNodes(layout().model.root)].find(({ id }) => id === 'submit')?.height, undefined);
});

test('screen proposal approval preserves surrounding Markdown and retained node comments', () => {
  const path = 'layouts/layout-notes.md';
  const text = '\uFEFF' + makeMarkdown({ schema: 1, id: 'layout-notes', type: 'layout', title: 'Notes' }, [
    'Intro kept verbatim.', '', '```athena-layout', 'version: 1', 'root:', '  id: root', '  type: container', '  children:',
    '    - id: title', '      type: heading', '      label: Before # keep this comment', '      custom_extension: preserved', '```', '', 'Trailing notes.',
  ].join('\n')).replace(/\n/g, '\r\n');
  const { current, apply } = project([{ path, text, hash: digest(text) }]);
  const layout = current().layouts[0];
  const id = apply({ type: 'propose', target: layout.id, base: layout.hash, title: 'Change the title', summary: 'Use the approved wording.',
    content: { model: { version: 1, root: { id: 'root', type: 'container', children: [{ id: 'title', type: 'heading', label: 'After' }] } } } }, 'model', agent);
  const proposal = current().proposals.find((entry) => entry.id === id)!;
  apply({ type: 'approve', proposal: id, base: proposal.hash, contentBase: proposal.screen?.proposed?.hash }, 'approval');
  assert.equal(current().layouts[0].text, text.replace('label: Before', 'label: After'));
});

test('navigation blocks accept children and viewport sizing changes preserve other overrides', () => {
  const { current, apply } = project();
  const target = apply({ type: 'create-layout', title: 'Navigation layout', template: 'dashboard' }, 'nav');
  const layout = () => current().layouts[0]!;
  const edit = (change: unknown, nonce: string) => apply({ type: 'edit-layout', target, base: layout().hash, change }, nonce);
  const find = (id: string) => [...layoutNodes(layout().model.root)].find((node) => node.id === id)!;
  const sidebar = edit({ operation: 'add', parent: 'dashboard', kind: 'sidebar' }, 'sidebar');
  const link = edit({ operation: 'add', parent: 'navigation', kind: 'button' }, 'link');
  edit({ operation: 'relocate', node: link, parent: sidebar }, 'move');
  assert.equal(find(sidebar).children?.[0].id, link);
  assert.throws(() => edit({ operation: 'relocate', node: sidebar, parent: sidebar }, 'cycle'), /itself/);

  const existing = layout();
  const model = structuredClone(existing.model);
  const node = [...layoutNodes(model.root)].find(({ id }) => id === sidebar)!;
  node.width = 220;
  node.responsive = { tablet: { width: 166 }, mobile: { direction: 'column', hidden: false, width: '80%' } };
  const proposalId = apply({ type: 'propose', target, base: existing.hash, title: 'Set baseline sizes',
    summary: 'Keep authored tablet and phone projections.', content: { model } }, 'projection', agent);
  const proposal = current().proposals.find(({ id }) => id === proposalId)!;
  apply({ type: 'approve', proposal: proposalId, base: proposal.hash, contentBase: proposal.screen?.proposed?.hash }, 'approve-sizes');
  edit({ operation: 'update', node: sidebar, fields: {}, responsiveSize: { viewport: 'mobile', width: 184, height: 140 } }, 'resize');
  assert.equal(find(sidebar).width, 220);
  assert.deepEqual(find(sidebar).responsive, {
    tablet: { width: 166 },
    mobile: { direction: 'column', hidden: false, width: 184, height: 140 },
  });
  edit({ operation: 'update', node: sidebar, fields: {}, responsiveSize: { viewport: 'mobile', width: null, height: undefined } }, 'inherit');
  assert.deepEqual(find(sidebar).responsive?.mobile, { direction: 'column', hidden: false, height: 140 });
});

test('confirming block removal reattaches affected tasks and rejects stale confirmations', () => {
  const target = 'layout-removal';
  const layoutText = makeMarkdown({ schema: 1, id: target, type: 'layout', title: 'Metrics' }, layoutMarkdown(makeLayout('dashboard')));
  const requirements = '## Requirements\r\n\r\nKeep my wording.\r\n\r\n## Acceptance criteria\r\n\r\n- Check the summary.\r\n';
  const taskText = [
    '\uFEFF---', 'schema: 1', 'id: task-existing', 'type: task', 'title: Build metrics # retain title comment', 'status: draft',
    'links: # keep list comment',
    '  - "layout-removal#metric-primary" # retained note',
    '  - layout-removal#metric-secondary # second note',
    '  - layout-removal#activity # unaffected link',
    '  - layout-removal',
    'extension: untouched', '---', '',
  ].join('\r\n') + requirements;
  const sources = [['layouts/' + target + '.md', layoutText], ['tasks/task-existing.md', taskText]]
    .map(([path, text]) => ({ path, text, hash: digest(text) }));
  const { current, apply } = project(sources);
  const layout = current().layouts[0];
  const metrics = [...layoutNodes(layout.model.root)].find(({ id }) => id === 'metrics')!;
  const keepTasks = () => layoutRemovalTasks(current(), layout, metrics).map(({ id, hash }) => ({ task: id, base: hash }));
  const action = { type: 'edit-layout', target, base: layout.hash, change: { operation: 'remove', node: metrics.id } };
  assert.throws(() => apply(action, 'unsafe'), /linked to a task/);
  assert.throws(() => apply({ ...action, change: { ...action.change, keepTasks: [{ task: 'task-existing', base: digest('stale') }] } }, 'stale'), /file changed/);
  const earlier = keepTasks();
  apply({ type: 'plan-layout', target, base: layout.hash, node: metrics.id }, 'new-task');
  assert.throws(() => apply({ ...action, change: { ...action.change, keepTasks: earlier } }, 'race'), /linked tasks changed/);
  assert.equal(current().layouts[0].text, layoutText);
  assert.equal(current().tasks.find(({ id }) => id === 'task-existing')?.text, taskText);

  apply({ ...action, change: { ...action.change, keepTasks: keepTasks() } }, 'confirmed');
  const after = current();
  assert.ok(![...layoutNodes(after.layouts[0].model.root)].some(({ id }) => id === metrics.id));
  const changed = after.tasks.find(({ id }) => id === 'task-existing')!;
  assert.deepEqual(changed.links, ['layout-removal#activity', target]);
  assert.ok(changed.text.startsWith('\uFEFF') && changed.text.endsWith(requirements));
  assert.equal(changed.text.replaceAll('\r\n', '').includes('\n'), false);
  for (const fragment of ['# retain title comment', '# keep list comment', '# retained note', '# second note', '# unaffected link', 'extension: untouched'])
    assert.ok(changed.text.includes(fragment), fragment);
  assert.deepEqual(after.tasks.find(({ id }) => id === 'task-new-task-1')?.links, [target]);
});

test('screen relinking preserves flow comments and avoids changing external YAML aliases', () => {
  const refs = new Set(['layout-demo#first', 'layout-demo#second']);
  const text = '---\nlinks: &kept [layout-demo#first, doc-help, # inner note\n] # outer note\nother: untouched\n---\n\nOriginal prose.\n';
  const updated = replaceFrontmatterLinks(text, refs, 'layout-demo');
  assert.equal(updated.match(/&kept/g)?.length, 1);
  for (const fragment of ['# inner note', '# outer note', 'other: untouched', 'Original prose.'])
    assert.ok(updated.includes(fragment), fragment);
  assert.throws(() => replaceFrontmatterLinks(text.replace('other: untouched', 'other: *kept'), refs, 'layout-demo'), /YAML aliases/);
  assert.throws(() => replaceFrontmatterLinks(
    '---\nlinks: [layout-demo#first, &ref layout-demo#second, doc-help]\nother: *ref\n---\n', refs, 'layout-demo'), /YAML aliases/);
});

test('the next task surfaces overlap with a live claim and ignores expired claims', () => {
  const taskSource = (id: string, fields: Record<string, unknown>) => {
    const path = 'tasks/' + id + '.md';
    const text = makeMarkdown({ schema: 1, id, type: 'task', title: id, ...fields }, '## Acceptance criteria\n\n- Check the result.');
    return { path, text, hash: digest(text) };
  };
  const { current } = project([
    taskSource('task-ready', { status: 'ready', priority: 'high', scope: { paths: ['./src/cards/**', 'src/other.ts'] } }),
    taskSource('task-active', { status: 'doing', scope: { paths: ['src\\cards\\detail.ts'] },
      claim: { by: 'Planner', session: 'test', since: '2026-12-01T08:00:00Z', expires: '2026-12-01T12:00:00Z' } }),
    taskSource('task-unrelated', { status: 'doing', scope: { paths: ['src/other.tsx'] },
      claim: { by: 'Other', session: 'other', since: '2026-12-01T08:00:00Z', expires: '2026-12-01T12:00:00Z' } }),
  ]);
  assert.deepEqual(nextTask(current(), Date.parse('2026-12-01T10:00:00Z'))?.warnings,
    [{ code: 'scope_conflict', task: 'task-active', agent: 'Planner', paths: ['./src/cards/**'] }]);
  assert.equal(nextTask(current(), Date.parse('2026-12-01T13:00:00Z'))?.warnings, undefined);
});
