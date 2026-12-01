import { watch, type FSWatcher } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { ZodError } from 'zod';
import { human, WorkspaceError } from '../../../packages/core/src/workflow.ts';
import type { Workspace } from '../../../packages/core/src/workspace.ts';
import { openWorkspace } from '../../../packages/fs/src/northstar.ts';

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

export function athenaApi(): Plugin {
  let opening: ReturnType<typeof openWorkspace> | undefined;
  const store = () => opening ??= openWorkspace().catch((error) => { opening = undefined; throw error; });
  let queue = Promise.resolve();
  let watcher: FSWatcher | undefined;
  let watchAttempted = false;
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

  async function serve(req: IncomingMessage, res: ServerResponse) {
    const host = req.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)) {
      send(res, 403, { code: 'forbidden', message: 'Open Athena on this computer.' });
      return;
    }
    const route = req.url?.split('?')[0];
    if (req.method === 'GET' && route === '/workspace') {
      const workspace = await schedule(() => snapshot(req.url === '/workspace?refresh'));
      const etag = '"' + workspace.revision + '"';
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-store' }).end();
      } else {
        res.setHeader('ETag', etag);
        send(res, 200, workspace);
      }
      return;
    }
    if (req.method === 'POST' && route === '/actions') {
      if (req.headers.origin !== 'http://' + host && req.headers.origin !== 'https://' + host) {
        send(res, 403, { code: 'forbidden', message: 'This action must come from the Athena tab.' });
        return;
      }
      const input = await requestBody(req);
      send(res, 200, await schedule(async () => {
        cached = undefined;
        return (await store()).apply(input, human);
      }));
      return;
    }
    send(res, 404, { code: 'not_found', message: 'Unknown Athena request.' });
  }

  function attach(server: { httpServer?: { once: (event: 'close', callback: () => void) => unknown } | null; middlewares: { use: (route: string, handler: (req: IncomingMessage, res: ServerResponse) => void) => unknown } }) {
    server.httpServer?.once('close', closeWatcher);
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
