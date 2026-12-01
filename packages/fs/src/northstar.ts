import { createHash, randomUUID } from 'node:crypto';
import { hostname, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { planAction, WorkspaceError, type Actor, type Edit } from '../../core/src/workflow.ts';
import { loadWorkspace, makeMarkdown, readDocument, type Diagnostic, type Workspace } from '../../core/src/workspace.ts';

const sample = fileURLToPath(new URL('../../../fixtures/projects/northstar/.athena/', import.meta.url));
export const defaultRoot = fileURLToPath(new URL('../../../.athena-workspaces/workspace', import.meta.url));
const managed = ['tasks', 'docs', 'diagrams', 'layouts', 'runs', 'proposals'];
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const digest = (bytes: Uint8Array | string) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

async function optional<T>(read: Promise<T>) {
  try { return await read; } catch (error) {
    if (errorCode(error) === 'ENOENT') return null;
    throw error;
  }
}

function relativeParts(path: string) {
  const parts = path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..' || /[\\:<>"|?*\x00-\x1f]/.test(part) || /[. ]$/.test(part))) {
    throw new WorkspaceError('out_of_root', 'Use a relative path within the project.');
  }
  return parts;
}

function inside(root: string, path: string) {
  const remainder = relative(root, path);
  if (isAbsolute(remainder) || remainder === '..' || remainder.startsWith('..' + sep)) {
    throw new WorkspaceError('out_of_root', 'A path resolves outside its project.');
  }
}

// Managed files use real directories. Following a junction would redirect a later write.
async function checkedPath(root: string, path: string, createParents = false) {
  const parts = relativeParts(path);
  let current = root;
  for (const [index, part] of parts.entries()) {
    current = join(current, part);
    let info = await optional(lstat(current));
    if (!info && createParents && index < parts.length - 1) {
      try { await mkdir(current); } catch (error) { if (errorCode(error) !== 'EEXIST') throw error; }
      info = await lstat(current);
    }
    if (!info) continue;
    if (info.isSymbolicLink()) throw new WorkspaceError('out_of_root', 'Managed paths cannot follow a symbolic link: ' + path);
    if (index < parts.length - 1 && !info.isDirectory()) throw new WorkspaceError('invalid_path', 'A parent is not a directory: ' + path);
    inside(root, await realpath(current));
  }
  return current;
}

function processAlive(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return true;
  try { process.kill(pid, 0); return true; } catch (error) { return errorCode(error) !== 'ESRCH'; }
}

async function reapStale(lock: string) {
  const info = await optional(stat(lock));
  if (!info || Date.now() - info.mtimeMs < 10_000) return;
  const owner = await optional(readFile(join(lock, 'owner.json'), 'utf8'));
  if (owner) {
    const data = JSON.parse(owner) as { pid: number; host: string };
    if (data.host !== hostname() || processAlive(data.pid)) return;
  }
  // Only one waiter can remove a stale lock. Refresh the owner under the marker.
  const marker = join(lock, '.reaping');
  try { await mkdir(marker); } catch (error) {
    if (errorCode(error) === 'EEXIST' || errorCode(error) === 'ENOENT') return;
    throw error;
  }
  const current = await optional(readFile(join(lock, 'owner.json'), 'utf8'));
  if (current === owner) await rm(lock, { recursive: true, force: true });
  else await rm(marker, { force: true, recursive: true });
}

async function withLock<T>(root: string, action: () => Promise<T>) {
  const locks = join(tmpdir(), 'athena', 'locks');
  await mkdir(locks, { recursive: true });
  const lock = join(locks, digest(process.platform === 'win32' ? root.toLowerCase() : root).slice(7) + '.lock');
  const deadline = Date.now() + 2_000;
  for (;;) {
    try { await mkdir(lock); break; } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error;
      if (Date.now() >= deadline) throw new WorkspaceError('busy', 'Another process is writing to this workspace. Try again.');
      await reapStale(lock);
      await delay(22 + Math.random() * 28);
    }
  }
  try {
    await writeFile(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, host: hostname(), since: new Date().toISOString() }), { flag: 'wx' });
    return await action();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

async function moveFile(from: string, to: string) {
  for (let attempt = 0; ; attempt += 1) {
    try { await rename(from, to); return; } catch (error) {
      if (process.platform !== 'win32' || attempt === 4 || !['EPERM', 'EBUSY'].includes(errorCode(error) ?? '')) throw error;
      await delay(50);
    }
  }
}

async function stage(path: string, bytes: Buffer) {
  const temp = join(dirname(path), '.' + basename(path) + '.athena-tmp-' + randomUUID());
  const file = await open(temp, 'wx');
  try {
    try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
  } catch (error) {
    await rm(temp, { force: true });
    throw error;
  }
  return temp;
}

async function currentFile(root: string, path: string) {
  return optional(readFile(await checkedPath(root, path)));
}

async function verifyFile(root: string, path: string, base: string | null) {
  const current = await currentFile(root, path);
  if ((current === null ? null : digest(current)) !== base) {
    throw new WorkspaceError(base === null ? 'exists' : 'stale_base', 'The file changed on disk: ' + path);
  }
  return current;
}

async function writePlan(root: string, edits: Edit[], guards: Pick<Edit, 'path' | 'base'>[] = []) {
  const staged: { relative: string; base: string | null; target: string; old: Buffer | null; temp: string; hash: string }[] = [];
  const applied: typeof staged = [];
  try {
    for (const edit of edits) {
      const path = '.athena/' + edit.path;
      const target = await checkedPath(root, path, true);
      const old = await verifyFile(root, path, edit.base);
      const bytes = Buffer.from(edit.text, 'utf8');
      staged.push({ relative: path, base: edit.base, target, old, temp: await stage(target, bytes), hash: digest(bytes) });
    }
    for (const guard of guards) await verifyFile(root, '.athena/' + guard.path, guard.base);
    for (const entry of staged) {
      await verifyFile(root, entry.relative, entry.base);
      await moveFile(entry.temp, entry.target);
      applied.push(entry);
    }
  } catch (error) {
    const failures: string[] = [];
    for (const entry of applied.reverse()) {
      try {
        await verifyFile(root, entry.relative, entry.hash);
        if (entry.old) {
          const temp = await stage(entry.target, entry.old);
          try { await moveFile(temp, entry.target); } finally { await rm(temp, { force: true }); }
        } else {
          await unlink(entry.target);
        }
      } catch {
        failures.push(entry.relative);
      }
    }
    if (failures.length) throw new WorkspaceError('write_conflict', 'A write was interrupted and these files need review: ' + failures.join(', '));
    throw error;
  } finally {
    await Promise.allSettled(staged.map(({ temp }) => rm(temp, { force: true })));
  }
}

async function walk(root: string, relativeDirectory: string, paths: string[], diagnostics: Diagnostic[]) {
  const directory = relativeDirectory ? await checkedPath(root, relativeDirectory) : root;
  const entries = await optional(readdir(directory, { withFileTypes: true }));
  for (const entry of entries ?? []) {
    if (entry.name.startsWith('.')) continue;
    const path = relativeDirectory ? relativeDirectory + '/' + entry.name : entry.name;
    if (entry.isSymbolicLink()) diagnostics.push({ path, message: 'Symbolic links in the workspace are skipped.' });
    else if (entry.isDirectory()) await walk(root, path, paths, diagnostics);
    else if (entry.isFile() && entry.name.endsWith('.md')) paths.push(path);
  }
}

async function readWorkspace(root: string): Promise<Workspace> {
  const athena = await checkedPath(root, '.athena');
  const diagnostics: Diagnostic[] = [];
  const paths = ['project.md', 'settings.md'];
  for (const directory of managed) {
    try { await walk(athena, directory, paths, diagnostics); } catch (error) {
      diagnostics.push({ path: directory, message: error instanceof Error ? error.message : String(error) });
    }
  }
  const reads = await Promise.all(paths.sort().map(async (path) => {
    try {
      const bytes = await currentFile(root, '.athena/' + path);
      return bytes ? { file: { path, hash: digest(bytes), text: decoder.decode(bytes) } } : {};
    } catch (error) {
      return { diagnostic: { path, message: error instanceof Error ? error.message : String(error) } };
    }
  }));
  const files = reads.flatMap(({ file }) => file ? [file] : []);
  diagnostics.push(...reads.flatMap(({ diagnostic }) => diagnostic ? [diagnostic] : []));
  const revision = digest(JSON.stringify([files.map(({ path, hash }) => [path, hash]), diagnostics]));
  return loadWorkspace(files, revision, root, diagnostics);
}

async function workspaceStarter(includeSample: boolean, title = 'Workspace'): Promise<Edit[]> {
  if (!includeSample) return [
    { path: 'diagrams/untitled.md', base: null, text: makeMarkdown({ schema: 1, id: 'diagram-untitled', type: 'diagram', title: 'Untitled diagram' },
      '```athena-diagram\nversion: 1\nkind: architecture\ndirection: LR\nnodes: []\nedges: []\n```') },
    { path: 'project.md', base: null, text: makeMarkdown({ schema: 1, id: 'workspace', type: 'project', title }) },
  ];
  const paths: string[] = [];
  await walk(sample, '', paths, []);
  paths.sort((a, b) => Number(a === 'project.md') - Number(b === 'project.md'));
  return Promise.all(paths.map(async (file) => ({
    path: file, base: null, text: decoder.decode(await readFile(join(sample, ...relativeParts(file)))),
  })));
}

export async function initializeWorkspace(path = process.env.ATHENA_ROOT || defaultRoot, options: { sample?: boolean; title?: string } = {}) {
  await mkdir(resolve(path), { recursive: true });
  const root = await realpath(resolve(path));
  await withLock(root, async () => {
    const athena = await checkedPath(root, '.athena');
    if (await optional(lstat(athena))) {
      if (await currentFile(root, '.athena/project.md')) return;
      const entries = await readdir(athena);
      if (entries.length) throw new WorkspaceError('exists', 'This folder already has an .athena directory without a project file.');
    }
    await writePlan(root, await workspaceStarter(!!options.sample, options.title));
  });
  return root;
}

export async function workspaceEntry(directory: string) {
  if (!isAbsolute(directory)) throw new WorkspaceError('invalid_path', 'Enter the full path to the project folder.');
  const root = await optional(realpath(directory));
  if (!root) throw new WorkspaceError('not_found', 'That project folder could not be found.');
  const bytes = await currentFile(root, '.athena/project.md');
  if (!bytes) throw new WorkspaceError('not_found', 'That folder does not contain an Athena project.');
  const { doc } = readDocument({ path: 'project.md', text: decoder.decode(bytes), hash: digest(bytes) });
  if (doc.type !== 'project') throw new WorkspaceError('validation_failed', 'The project metadata is invalid.');
  return { title: doc.title, directory: root };
}

export async function listLocalWorkspaces(current?: string) {
  const parent = dirname(defaultRoot);
  const entries = await optional(readdir(parent, { withFileTypes: true })) ?? [];
  const paths = new Set(entries.filter((entry) => entry.isDirectory()).map((entry) => join(parent, entry.name)));
  if (current) paths.add(current);
  if (process.env.ATHENA_ROOT) paths.add(resolve(process.env.ATHENA_ROOT));
  const roots = [...paths];
  const workspaces = new Map<string, Awaited<ReturnType<typeof workspaceEntry>>>();
  for (let index = 0; index < roots.length; index += 16) {
    const batch = await Promise.allSettled(roots.slice(index, index + 16).map(workspaceEntry));
    for (const result of batch) if (result.status === 'fulfilled') workspaces.set(result.value.directory, result.value);
  }
  return [...workspaces.values()].sort((a, b) => a.title.localeCompare(b.title) || a.directory.localeCompare(b.directory));
}

export async function createLocalWorkspace(title: string, selected?: string) {
  if (selected) {
    if (!isAbsolute(selected)) throw new WorkspaceError('invalid_path', 'Enter the full path to the project folder.');
    const directory = await optional(realpath(selected));
    if (!directory || !(await stat(directory)).isDirectory()) throw new WorkspaceError('not_found', 'Choose an existing folder for this project.');
    return workspaceEntry(await initializeWorkspace(directory, { title }));
  }
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 45) || 'workspace';
  const directory = join(dirname(defaultRoot), 'project-' + slug + '-' + randomUUID().slice(0, 8));
  return workspaceEntry(await initializeWorkspace(directory, { title }));
}

export async function openWorkspace(path?: string) {
  const selected = path ?? process.env.ATHENA_ROOT;
  const root = selected ? await realpath(resolve(selected)) : await initializeWorkspace(defaultRoot);
  return {
    root,
    read: () => withLock(root, () => readWorkspace(root)),
    readInput: async (path: string) => {
      const bytes = await currentFile(root, path);
      if (!bytes) throw new WorkspaceError('not_found', 'File not found: ' + path);
      return decoder.decode(bytes);
    },
    apply: (input: unknown, actor: Actor) => withLock(root, async () => {
      const workspace = await readWorkspace(root);
      const plan = planAction(workspace, input, actor, Date.now(), randomUUID());
      await writePlan(root, plan.edits, plan.guards);
      return { id: plan.id, workspace: await readWorkspace(root) };
    }),
  };
}
