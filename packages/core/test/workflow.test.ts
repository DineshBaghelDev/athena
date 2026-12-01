import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { appendFrontmatterLinks, contextPack, diagramDiff, editFields, loadWorkspace, readDocument, type Source } from '../src/workspace.ts';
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
