import assert from 'node:assert/strict';
import test from 'node:test';
import { advance, demoWorkflow, initialSession, nextTask } from '../src/workflow.ts';
import { addedElements, contextPack } from '../src/workspace.ts';
import { loadNorthstar } from '../../fs/src/northstar.ts';

const workspace = await loadNorthstar();

test('the proposed retry node and both directions of retry routing are additions', () => {
  const changes = addedElements(workspace.currentDiagram, workspace.proposedDiagram);
  assert.deepEqual(changes.nodes.map(({ id }) => id), ['retry']);
  assert.deepEqual(changes.edges.map(({ from, to }) => [from, to]), [['worker', 'retry'], ['retry', 'worker']]);
});

test('approval is required for a claim and changes requested leave the task in Draft', () => {
  const draft = initialSession(workspace);
  assert.equal(nextTask(workspace, draft), null);
  assert.equal(advance(workspace, draft, { type: 'claim', agent: 'Codex' }), draft);
  const pending = advance(workspace, draft, { type: 'request-changes', feedback: ' Retry only timeouts. ' });
  assert.equal(pending.feedback, 'Retry only timeouts.');
  assert.equal(pending.stage, 'draft');
  assert.equal(advance(workspace, pending, { type: 'approve' }), pending);
  assert.deepEqual(advance(workspace, pending, { type: 'reset' }), draft);
});

test('a run with failed acceptance criteria remains in Review', () => {
  const ready = advance(workspace, initialSession(workspace), { type: 'approve' });
  assert.equal(nextTask(workspace, ready)?.id, workspace.linkedTask.id);
  const claimed = advance(workspace, ready, { type: 'claim', agent: 'Codex' });
  assert.equal(advance(workspace, claimed, { type: 'claim', agent: 'another' }), claimed);
  const review = advance(workspace, claimed, { type: 'record-run', results: [true, false, true] });
  assert.equal(review.stage, 'review');
  assert.equal(advance(workspace, review, { type: 'verify' }), review);
});

test('the demo reaches Done and the approved context includes both retry edges', () => {
  const demo = demoWorkflow(workspace);
  assert.deepEqual(demo.transitions, ['draft', 'ready', 'doing', 'review', 'done']);
  assert.ok(demo.run?.results.every(({ passed }) => passed));
  assert.match(demo.context!, /Analytics worker → Retry queue \(Transient failure\)/);
  assert.match(demo.context!, /Retry queue → Analytics worker \(Retry delivery\)/);
  assert.doesNotMatch(contextPack(workspace, workspace.linkedTask.id)!, /Transient failure\)/);
});
