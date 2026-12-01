import { fixtureFiles, loadWorkspace, type FixtureFiles } from '../../../packages/core/src/workspace.ts';

const markdown = import.meta.glob<string>('/fixtures/projects/northstar/.athena/**/*.md', {
  eager: true, query: '?raw', import: 'default',
});

export const workspace = loadWorkspace(Object.fromEntries(Object.entries(fixtureFiles).map(([key, path]) => [
  key, markdown[`/fixtures/projects/northstar/.athena/${path}`],
])) as FixtureFiles);
