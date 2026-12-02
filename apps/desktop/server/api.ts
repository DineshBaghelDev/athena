import { createHash } from 'node:crypto';
import { watch, type FSWatcher } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { z, ZodError } from 'zod';
import { human, WorkspaceError } from '../../../packages/core/src/workflow.ts';
import type { Workspace } from '../../../packages/core/src/workspace.ts';
import { createLocalWorkspace, listLocalWorkspaces, openWorkspace, workspaceEntry } from '../../../packages/fs/src/northstar.ts';

const projectSelection = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('open'), directory: z.string().trim().min(1).max(2500) }),
  z.object({ operation: z.literal('create'), title: z.string().trim().min(1).max(150), directory: z.string().trim().min(1).max(2500).optional() }),
]);

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

async function requestBody(req: IncomingMessage) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new WorkspaceError('validation_failed', 'Expected JSON.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 400_000) throw new WorkspaceError('validation_failed', 'The request is too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown; }
  catch { throw new WorkspaceError('validation_failed', 'Invalid JSON.'); }
}

function projectSession(directory?: string) {
  let opening: ReturnType<typeof openWorkspace> | undefined;
  const store = () => opening ??= (async () => openWorkspace(directory ? (await workspaceEntry(directory)).directory : undefined))()
    .catch((error) => { opening = undefined; throw error; });
  let queue = Promise.resolve();
  let watcher: FSWatcher | undefined;
  let watchAttempted = false;
  let closed = false;
  let generation = 0;
  let cached: { workspace: Workspace; generation: number; checkedAt: number } | undefined;

  function closeWatcher() {
    watcher?.close();
    watcher = undefined;
  }

  async function snapshot(force: boolean) {
    const workspaceStore = await store();
    if (!watchAttempted) {
      watchAttempted = true;
      try {
        watcher = watch(join(workspaceStore.root, '.athena'), { recursive: true, persistent: false }, () => { generation++; });
        watcher.on('error', closeWatcher);
        if (closed) closeWatcher();
      } catch { /* Fall back to reading the project on each request. */ }
    }
    if (!force && watcher && cached?.generation === generation && Date.now() - cached.checkedAt < 8_000) return cached.workspace;
    const started = generation;
    const workspace = await workspaceStore.read();
    cached = { workspace, generation: started, checkedAt: Date.now() };
    return workspace;
  }

  function schedule<T>(operation: () => Promise<T>) {
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  return { root: async () => (await store()).root, snapshot: (force: boolean) => schedule(() => snapshot(force)), close: () => { closed = true; closeWatcher(); },
    apply: (input: unknown) => schedule(async () => { cached = undefined; return (await store()).apply(input, human); }) };
}

function agentConnection(root: string, entry: string) {
  const name = 'athena-' + createHash('sha256').update(root).digest('hex').slice(0, 10);
  const command = process.execPath;
  const args = [entry, '--root', root, '--agent', 'Codex'];
  const quote = (value: string) => process.platform === 'win32' ? "'" + value.replaceAll("'", "''") + "'" : "'" + value.replaceAll("'", "'\\''") + "'";
  return {
    platform: process.platform,
    command: ['codex', 'mcp', 'add', name, '--', ...[command, ...args].map(quote)].join(' '),
    configuration: JSON.stringify({ mcpServers: { [name]: { command, args } } }, null, 2),
  };
}

export function athenaApi(mcpEntrypoint: string): Plugin {
  const sessions = new Map<string, ReturnType<typeof projectSession>>();
  async function session(directory?: string) {
    // Resolve aliases before caching so equivalent spellings share one queue and watcher.
    // An omitted project keeps openWorkspace's existing default-root behavior.
    const canonical = directory === undefined ? undefined : (await workspaceEntry(directory)).directory;
    const key = canonical ?? '';
    const current = sessions.get(key) ?? projectSession(canonical);
    sessions.delete(key);
    sessions.set(key, current);
    if (sessions.size > 12) {
      const [leastRecent] = sessions.keys();
      sessions.get(leastRecent)?.close();
      sessions.delete(leastRecent);
    }
    return current;
  }

  async function serve(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)) {
      send(res, 403, { code: 'forbidden', message: 'Open Athena on this computer.' });
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const route = url.pathname;
    const directory = url.searchParams.get('project') ?? undefined;
    if (directory && directory.length > 2500) throw new WorkspaceError('invalid_path', 'That project path is too long.');
    if (req.method === 'GET' && route === '/projects') {
      send(res, 200, { projects: await listLocalWorkspaces(directory) });
      return;
    }
    if (req.method === 'GET' && route === '/agent-connection') {
      send(res, 200, agentConnection(await (await session(directory)).root(), mcpEntrypoint));
      return;
    }
    if (req.method === 'GET' && route === '/workspace') {
      const workspace = await (await session(directory)).snapshot(url.searchParams.has('refresh'));
      const etag = '"' + workspace.revision + '"';
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-store' }).end();
      } else {
        res.setHeader('ETag', etag);
        send(res, 200, workspace);
      }
      return;
    }
    if (req.method === 'POST' && (route === '/actions' || route === '/projects')) {
      if (req.headers.origin !== 'http://' + host && req.headers.origin !== 'https://' + host) {
        send(res, 403, { code: 'forbidden', message: 'This action must come from the Athena tab.' });
        return;
      }
      const input = await requestBody(req);
      if (route === '/projects') {
        const choice = projectSelection.parse(input);
        send(res, 200, choice.operation === 'open' ? await workspaceEntry(choice.directory) : await createLocalWorkspace(choice.title, choice.directory));
      } else send(res, 200, await (await session(directory)).apply(input));
      return;
    }
    send(res, 404, { code: 'not_found', message: 'Unknown Athena request.' });
  }

  function attach(server: { httpServer?: { once: (event: 'close', callback: () => void) => unknown } | null; middlewares: { use: (route: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => unknown } }) {
    server.httpServer?.once('close', () => { sessions.forEach((current) => current.close()); sessions.clear(); });
    server.middlewares.use('/api/athena', (req, res) => {
      void serve(req, res).catch((error: unknown) => {
        if (error instanceof WorkspaceError) {
          const conflict = ['stale_base', 'busy', 'exists', 'write_conflict'].includes(error.code);
          send(res, conflict ? 409 : 400, { code: error.code, message: error.message });
        } else if (error instanceof ZodError) {
          send(res, 400, { code: 'validation_failed', message: error.issues.map((issue) => issue.message).join('. ') });
        } else {
          const message = error instanceof Error ? error.message : String(error);
          send(res, 500, { code: 'workspace_unavailable', message });
        }
      });
    });
  }

  return { name: 'athena-workspace-api', configureServer: attach, configurePreviewServer: attach };
}
