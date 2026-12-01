import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { contextPack, loadWorkspace, makeMarkdown, type Source } from '../src/workspace.ts';

const source = (path: string, fields: Record<string, unknown>, body = ''): Source => {
  const text = makeMarkdown(fields, body);
  return { path, text, hash: 'sha256:' + createHash('sha256').update(text).digest('hex') };
};

test('context packs lead with acceptance, show dependency and latest run state, and list omitted refs', () => {
  const workspace = loadWorkspace([
    source('project.md', { schema: 1, id: 'project', type: 'project' }),
    source('settings.md', { schema: 1, id: 'settings', type: 'settings', context_pack: { token_budget: 30 } }),
    source('tasks/dependency.md', { schema: 1, id: 'task-dependency', type: 'task', status: 'review' },
      '## Acceptance criteria\n\n- Dependency acceptance.'),
    source('tasks/current.md', { schema: 1, id: 'task-current', type: 'task', status: 'doing', links: ['doc-requirements'], depends_on: ['task-dependency'] },
      '## Requirements\n\nBuild the bounded prompt.\n\n## Acceptance criteria\n\n- Keep this criterion first.'),
    source('docs/requirements.md', { schema: 1, id: 'doc-requirements', type: 'doc', title: 'Long requirements' }, 'Full linked reference. '.repeat(200)),
    source('runs/latest.md', { schema: 1, id: 'run-latest', type: 'run', task: 'task-current', agent: 'Agent', ended: '2026-12-01T12:00:00Z', outcome: 'failed', verify: [] }, 'Latest run summary.'),
  ], 'test', 'context');

  const pack = contextPack(workspace, 'task-current')!;
  assert.ok(pack.indexOf('## Acceptance criteria') < pack.indexOf('## Requirements'));
  assert.match(pack, /Keep this criterion first/);
  assert.match(pack, /task-dependency: task-dependency — review/);
  assert.match(pack, /Latest run summary/);
  assert.match(pack, /## Omitted references[\s\S]*doc-requirements/);
  assert.match(pack, /Core task instructions use about .* above the configured estimate of 30/);
  assert.doesNotMatch(pack, /Full linked reference/);
  assert.match(contextPack(workspace, 'task-current', { tokenBudget: 100_000 })!, /Full linked reference/);
  assert.equal(contextPack(workspace, 'unknown-task'), null);
});
