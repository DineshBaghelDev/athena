import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { human, WorkspaceError } from '../../core/src/workflow.ts';
import { initializeWorkspace, openWorkspace } from '../src/northstar.ts';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../../cli/src/main.ts', import.meta.url));

test('two processes cannot claim the same task and disk changes are visible to another reader', { timeout: 45_000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'athena-workspace-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await initializeWorkspace(root);
  const store = await openWorkspace(root);
  let ws = await store.read();
  const proposal = ws.proposals[0];
  const first = await store.apply({ type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposal.proposed!.hash }, human);
  const task = first.workspace.tasks.find(({ id }) => id === 'task-retry-routing')!;
  assert.equal(task.status, 'ready');

  const args = (agent: string) => [cli, '--root', root, '--agent', agent, '--base', task.hash, 'task', 'claim', task.id];
  const claims = await Promise.allSettled([run(process.execPath, args('First')), run(process.execPath, args('Second'))]);
  assert.equal(claims.filter(({ status }) => status === 'fulfilled').length, 1);
  assert.equal(claims.filter(({ status }) => status === 'rejected').length, 1);
  const losing = claims.find((entry) => entry.status === 'rejected');
  if (losing?.status === 'rejected') assert.match(losing.reason.stderr, /stale_base|busy/);
  // The lock can time out under load. A retry of that original request must still refuse its old hash.
  await assert.rejects(run(process.execPath, args('Retry')), (error: unknown) =>
    error instanceof Error && 'stderr' in error && /stale_base/.test(String(error.stderr)));

  const reopened = await openWorkspace(root);
  ws = await reopened.read();
  const active = ws.tasks.find(({ id }) => id === task.id)!;
  assert.equal(active.status, 'doing');
  assert.match(active.claim!.by, /^(First|Second)$/);
  const source = join(root, '.athena', ...active.path.split('/'));
  assert.match(await readFile(source, 'utf8'), /status: doing/);
  await writeFile(source, active.text.replace('## Requirements', '# External note\n\n## Requirements'), 'utf8');
  await assert.rejects(reopened.apply({ type: 'release', task: active.id, base: active.hash }, human),
    (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  assert.match((await reopened.read()).tasks.find(({ id }) => id === active.id)!.text, /External note/);
});

test('a project input path cannot escape through traversal or a directory link', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'athena-boundary-'));
  const outside = await mkdtemp(join(tmpdir(), 'athena-outside-'));
  t.after(async () => { await rm(root, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); });
  await initializeWorkspace(root);
  await writeFile(join(outside, 'private.md'), '# Outside', 'utf8');
  await symlink(outside, join(root, 'redirected'), process.platform === 'win32' ? 'junction' : 'dir');
  const store = await openWorkspace(root);
  for (const path of ['../private.md', 'redirected/private.md']) {
    await assert.rejects(store.readInput(path), (error) => error instanceof WorkspaceError && error.code === 'out_of_root');
  }
});
