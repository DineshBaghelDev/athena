import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('the stdio server lists tools and returns sample documents and readiness', { timeout: 30_000 }, async (t) => {
  const path = fileURLToPath(new URL('../src/main.ts', import.meta.url));
  const server = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  t.after(() => { server.stdin.end(); server.kill(); });
  const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
  server.stderr.on('data', (chunk) => t.diagnostic(String(chunk)));
  let requestId = 0;

  async function request(method: string, params: unknown = {}) {
    const id = ++requestId;
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    const response = await lines.next();
    assert.equal(response.done, false, 'MCP server closed before replying');
    const message = JSON.parse(response.value);
    assert.equal(message.id, id);
    assert.ok(!message.error, JSON.stringify(message.error));
    return message.result;
  }

  await request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'athena-smoke', version: '1.0.0' } });
  server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const { tools } = await request('tools/list');
  assert.ok(tools.some(({ name }: { name: string }) => name === 'get_context_pack'));
  const original = await request('tools/call', { name: 'read_document', arguments: { id: 'diagram-ingestion' } });
  assert.match(original.structuredContent.hash, /^sha256:[0-9a-f]{64}$/);
  assert.match(original.structuredContent.text, /```athena-diagram/);
  const before = await request('tools/call', { name: 'next_task', arguments: {} });
  assert.equal(before.structuredContent.task, null);
  const after = await request('tools/call', { name: 'next_task', arguments: { approved: true } });
  assert.equal(after.structuredContent.task.id, 'task-retry-routing');
  const missing = await request('tools/call', { name: 'read_document', arguments: { id: '../../other' } });
  assert.equal(missing.isError, true);
});
