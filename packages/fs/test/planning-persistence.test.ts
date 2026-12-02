import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { human, WorkspaceError } from '../../core/src/workflow.ts';
import { initializeWorkspace, openWorkspace } from '../src/northstar.ts';

async function filesUnder(path: string) {
  try {
    return (await readdir(path)).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function snapshot(root: string, paths: string[]) {
  return Promise.all(paths.map(async (path) => [path, await readFile(join(root, '.athena', path), 'utf8')] as const));
}

test('planning persistence isolates local roots and a stale layout approval writes nothing', async (t) => {
  const rootA = await mkdtemp(join(tmpdir(), 'athena-plan-a-'));
  const rootB = await mkdtemp(join(tmpdir(), 'athena-plan-b-'));
  t.after(async () => {
    await rm(rootA, { recursive: true, force: true });
    await rm(rootB, { recursive: true, force: true });
  });
  await Promise.all([initializeWorkspace(rootA), initializeWorkspace(rootB)]);
  const storeA = await openWorkspace(rootA);
  const storeB = await openWorkspace(rootB);

  const [docA, docB] = await Promise.all([
    storeA.apply({ type: 'create-doc', title: 'A brief', markdown: 'Root A requirements.' }, human),
    storeB.apply({ type: 'create-doc', title: 'B brief', markdown: 'Root B requirements.' }, human),
  ]);
  const [layoutA, layoutB] = await Promise.all([
    storeA.apply({ type: 'create-layout', title: 'A screen', template: 'blank', brief: docA.id }, human),
    storeB.apply({ type: 'create-layout', title: 'B screen', template: 'blank', brief: docB.id }, human),
  ]);
  assert.notEqual(docA.id, docB.id);
  assert.notEqual(layoutA.id, layoutB.id);

  const initial = (await storeA.read()).layouts.find(({ id }) => id === layoutA.id)!;
  const model = { ...initial.model, root: { ...initial.model.root, children: [{ id: 'summary', type: 'card', label: 'Summary' }] } };
  const proposalResult = await storeA.apply({
    type: 'propose', target: layoutA.id, base: initial.hash, title: 'Plan summary', summary: 'Add a summary card.',
    content: { model },
    plan: [{ key: 'summary', title: 'Build summary', blocks: ['summary'], acceptance: ['Show the summary.'] }],
  }, { kind: 'agent', name: 'Planner' });
  const proposal = proposalResult.workspace.proposals.find(({ id }) => id === proposalResult.id)!;
  assert.ok(proposal.screen?.proposed);
  assert.equal(proposalResult.workspace.tasks.length, 0);

  // Change the saved layout after proposal creation so approval is stale.
  const changed = (await storeA.read()).layouts.find(({ id }) => id === layoutA.id)!;
  await storeA.apply({ type: 'describe-layout', target: layoutA.id, base: changed.hash, title: 'A screen revised', brief: docA.id }, human);
  const layoutPath = `layouts/${layoutA.id}.md`;
  const proposalPath = `proposals/${proposal.id}/proposal.md`;
  const before = await snapshot(rootA, [layoutPath, proposalPath]);
  const taskFilesBefore = await filesUnder(join(rootA, '.athena', 'tasks'));
  await assert.rejects(storeA.apply({
    type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposal.screen!.proposed!.hash,
  }, human), (error) => error instanceof WorkspaceError && error.code === 'stale_base');
  assert.deepEqual(await snapshot(rootA, [layoutPath, proposalPath]), before);
  assert.deepEqual(await filesUnder(join(rootA, '.athena', 'tasks')), taskFilesBefore);
  assert.equal((await storeA.read()).tasks.length, 0);

  // A new proposal against the current layout can still be approved successfully.
  const current = (await storeA.read()).layouts.find(({ id }) => id === layoutA.id)!;
  const freshModel = { ...current.model, root: { ...current.model.root, children: [{ id: 'summary-fresh', type: 'card', label: 'Fresh summary' }] } };
  const freshResult = await storeA.apply({
    type: 'propose', target: layoutA.id, base: current.hash, title: 'Fresh summary plan', summary: 'Add a fresh summary card.',
    content: { model: freshModel },
    plan: [{ key: 'summary', title: 'Build fresh summary', blocks: ['summary-fresh'], acceptance: ['Show the fresh summary.'] }],
  }, { kind: 'agent', name: 'Planner' });
  const freshProposal = freshResult.workspace.proposals.find(({ id }) => id === freshResult.id)!;
  assert.ok(freshProposal.screen?.proposed);
  const approved = await storeA.apply({
    type: 'approve', proposal: freshProposal.id, base: freshProposal.hash, contentBase: freshProposal.screen!.proposed!.hash,
  }, human);
  assert.equal(approved.workspace.layouts.find(({ id }) => id === layoutA.id)?.model.root.children?.[0].id, 'summary-fresh');
  assert.equal(approved.workspace.tasks.some(({ title }) => title === 'Build fresh summary'), true);
  assert.equal(approved.workspace.proposals.find(({ id }) => id === freshProposal.id)?.status, 'accepted');
  assert.equal((await storeB.read()).layouts.find(({ id }) => id === layoutB.id)?.title, 'B screen');
  assert.equal((await storeB.read()).documents.find(({ id }) => id === docB.id)?.title, 'B brief');
});
