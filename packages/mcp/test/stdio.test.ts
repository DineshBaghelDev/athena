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
});
