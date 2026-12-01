import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fixtureFiles, loadWorkspace, type Document, type FixtureFiles } from '../../core/src/workspace.ts';

const bundledProject = new URL('../../../fixtures/projects/northstar/.athena/', import.meta.url);

export async function loadNorthstar() {
  const root = await realpath(bundledProject);
  const files = await Promise.all(Object.entries(fixtureFiles).map(async ([key, path]) => {
    const resolved = await realpath(join(root, path));
    const withinRoot = relative(root, resolved);
    if (isAbsolute(withinRoot) || withinRoot === '..' || withinRoot.startsWith(`..${sep}`)) {
      throw new Error(`Fixture path leaves the sample project: ${path}`);
    }
    return [key, await readFile(resolved, 'utf8')];
  }));
  return loadWorkspace(Object.fromEntries(files) as FixtureFiles);
}

export function documentResult({ id, path, type, text }: Document) {
  const hash = `sha256:${createHash('sha256').update(text).digest('hex')}`;
  return { id, type, path, text, hash, diagnostics: [] };
}
