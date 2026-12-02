import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { human } from '../../core/src/workflow.ts';
import { initializeWorkspace, openWorkspace } from '../../fs/src/northstar.ts';

test('stdio actions and human decisions share persisted proposals, claims, checks, and task state', { timeout: 45_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'athena-mcp-'));
  await initializeWorkspace(root, { sample: true });
  const store = await openWorkspace(root);
  const path = fileURLToPath(new URL('../src/main.ts', import.meta.url));
  const server = spawn(process.execPath, [path, '--root', root, '--agent', 'Test agent'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  t.after(async () => { server.stdin.end(); server.kill(); await rm(root, { recursive: true, force: true }); });
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  server.stderr.on('data', (chunk) => t.diagnostic(String(chunk)));
  let requestId = 0;

  async function request(method: string, params: unknown = {}) {
    const id = ++requestId;
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const response = await lines.next();
    assert.equal(response.done, false, 'MCP server closed before replying');
    const message = JSON.parse(response.value);
    assert.equal(message.id, id);
    assert.ok(!message.error, JSON.stringify(message.error));
    return message.result;
  }
  const tool = (name: string, args: Record<string, unknown> = {}) => request('tools/call', { name, arguments: args });

  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'athena-smoke', version: '1.0.0' } });
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const { tools } = await request('tools/list');
  assert.ok(tools.some(({ name }: { name: string }) => name === 'create_proposal'));
  assert.equal((await tool('next_task')).structuredContent.task, null);

  const diagram = (await tool('read_diagram', { id: 'diagram-ingestion' })).structuredContent;
  const suggested = await tool('create_proposal', {
    title: 'Add a health monitor', summary: 'Show a monitor in the architecture.',
    changes: [{ id: 'diagram-ingestion', base: diagram.hash, model: {
      ...diagram.model, nodes: [...diagram.model.nodes, { id: 'monitor', type: 'service', text: 'Health monitor' }],
    } }],
  });
  assert.ok(!suggested.isError, JSON.stringify(suggested));
  let workspace = await store.read();
  const optional = workspace.proposals.find(({ id }) => id === suggested.structuredContent.id)!;
  const rejection = await store.apply({ type: 'request-changes', proposal: optional.id, base: optional.hash,
    contentBase: optional.proposed?.hash, feedback: 'Keep this outside the event pipeline.' }, human);
  assert.equal(rejection.workspace.proposals.find(({ id }) => id === optional.id)?.status, 'rejected');

  const original = workspace.proposals.find(({ id }) => id === 'prop-014')!;
  await store.apply({ type: 'approve', proposal: original.id, base: original.hash, contentBase: original.proposed!.hash }, human);
  const ready = (await tool('next_task')).structuredContent.task;
  assert.equal(ready.id, 'task-retry-routing');
  const claim = await tool('claim_task', { task: ready.id, base: ready.hash });
  assert.equal(claim.structuredContent.status, 'doing');
  const pack = await tool('get_context_pack', { task: ready.id });
  assert.match(pack.structuredContent.markdown, /Retry delivery/);

  const failed = await tool('record_run', {
    task: ready.id, base: claim.structuredContent.hash, summary: 'A recorded failure.',
    verify: ready.acceptance.map((step: string) => ({ step, result: 'failed' })),
  });
  assert.ok(failed.structuredContent.id.startsWith('run-'));
  workspace = await store.read();
  assert.equal(workspace.tasks.find(({ id }) => id === ready.id)?.status, 'doing');
  const passing = await tool('record_run', {
    task: ready.id, base: claim.structuredContent.hash, summary: 'A recorded passing result.',
    verify: ready.acceptance.map((step: string) => ({ step, result: 'passed' })),
  });
  assert.ok(passing.structuredContent.id.startsWith('run-'));

  workspace = await store.read();
  const review = workspace.tasks.find(({ id }) => id === ready.id)!;
  assert.equal(review.status, 'review');
  await store.apply({ type: 'verify', task: review.id, base: review.hash }, human);
  const reopened = await openWorkspace(root);
  assert.equal((await reopened.read()).tasks.find(({ id }) => id === ready.id)?.status, 'done');
  assert.match(await readFile(join(root, '.athena', 'runs', passing.structuredContent.id + '.md'), 'utf8'), /A recorded passing result/);

  const { id: brief } = await store.apply({ type: 'create-doc', title: 'Deployment brief', markdown: 'Show the release history on mobile.' }, human);
  const { id: target } = await store.apply({ type: 'create-layout', title: 'Deployment overview', template: 'blank', brief }, human);
  const screen = (await tool('read_layout', { id: target })).structuredContent;
  assert.deepEqual(screen.brief, [brief]);
  const plan = await tool('create_plan', {
    target, base: screen.hash, title: 'Plan deployment history', summary: 'Show deployments by date.',
    model: { ...screen.model, root: { ...screen.model.root, children: [{ id: 'history', type: 'list', label: 'Deployment history' }] } },
    tasks: [
      { key: 'history', title: 'Build deployment history', blocks: ['history'], acceptance: ['History appears at the mobile width.'] },
      { key: 'states', title: 'Handle history states', blocks: ['history'], after: ['history'], acceptance: ['Show an empty state when there are no releases.'] },
    ],
  });
  assert.ok(!plan.isError, JSON.stringify(plan));
  const proposed = (await store.read()).proposals.find(({ id }) => id === plan.structuredContent.id)!;
  assert.equal((await tool('next_task')).structuredContent.task, null);
  await store.apply({ type: 'approve', proposal: proposed.id, base: proposed.hash, contentBase: proposed.screen?.proposed?.hash }, human);
  workspace = await store.read();
  const layout = workspace.layouts.find(({ id }) => id === target)!;
  const tasks = workspace.tasks.filter(({ links }) => links.some((link) => link.startsWith(target + '#')));
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every(({ status }) => status === 'draft'));
  await store.apply({ type: 'queue-layout', target, base: layout.hash, tasks: tasks.map(({ id, hash }) => ({ task: id, base: hash })) }, human);
  const planned = (await tool('next_task')).structuredContent.task;
  assert.equal(planned.title, 'Build deployment history');
  const plannedClaim = await tool('claim_task', { task: planned.id, base: planned.hash });
  const plannedPack = (await tool('get_context_pack', { task: planned.id })).structuredContent.markdown;
  assert.match(plannedPack, /Deployment history \[history/);
  assert.match(plannedPack, /Show the release history on mobile/);
  const reported = await tool('record_run', {
    task: planned.id, base: plannedClaim.structuredContent.hash, summary: 'Checked history at the mobile review width.',
    verify: [{ result: 'passed', step: 'History appears at the mobile width.' }],
  });
  assert.ok(!reported.isError, JSON.stringify(reported));
  assert.equal((await tool('next_task')).structuredContent.task, null);
  const completion = (await store.read()).tasks.find(({ id }) => id === planned.id)!;
  await store.apply({ type: 'verify', task: completion.id, base: completion.hash }, human);
  assert.equal((await tool('next_task')).structuredContent.task.title, 'Handle history states');
});
