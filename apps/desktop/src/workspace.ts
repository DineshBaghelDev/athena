import { useCallback, useEffect, useRef, useState } from 'react';
import type { Action } from '../../../packages/core/src/workflow.ts';
import type { Workspace } from '../../../packages/core/src/workspace.ts';

export function workspaceApi(path: string, refresh = false) {
  const query = new URLSearchParams();
  const project = new URLSearchParams(window.location.search).get('project');
  if (project) query.set('project', project);
  if (refresh) query.set('refresh', '');
  return '/api/athena/' + path + (query.size ? '?' + query : '');
}

async function errorResponse(response: Response) {
  try {
    const result = await response.json() as { message?: string };
    return result.message || 'Workspace request failed (' + response.status + ').';
  } catch {
    return 'The Athena workspace server did not respond. Restart Athena and try again.';
  }
}

export function useWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [connectionError, setConnectionError] = useState('');
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const etag = useRef('');
  const request = useRef<AbortController | null>(null);
  const writing = useRef(false);

  const refresh = useCallback(async (force = false) => {
    if (request.current || writing.current) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(workspaceApi('workspace', force), {
        cache: 'no-store', headers: etag.current ? { 'If-None-Match': etag.current } : {},
        signal: controller.signal,
      });
      if (response.status !== 304) {
        if (!response.ok) throw new Error(await errorResponse(response));
        const snapshot = await response.json() as Workspace;
        if (!controller.signal.aborted) {
          etag.current = response.headers.get('ETag') ?? '';
          setWorkspace(snapshot);
        }
      }
      if (!controller.signal.aborted) setConnectionError('');
    } catch (error) {
      if (!controller.signal.aborted) setConnectionError(error instanceof Error ? error.message : String(error));
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 1200);
    const focus = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
      request.current?.abort();
      request.current = null;
    };
  }, [refresh]);

  const perform = useCallback(async (action: Action) => {
    if (writing.current) return null;
    request.current?.abort();
    request.current = null;
    writing.current = true;
    setSaving(true);
    setActionError('');
    try {
      const response = await fetch(workspaceApi('actions'), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action),
      });
      if (!response.ok) throw new Error(await errorResponse(response));
      const saved = await response.json() as { id: string; workspace: Workspace };
      etag.current = '"' + saved.workspace.revision + '"';
      setWorkspace(saved.workspace);
      setConnectionError('');
      return saved;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      writing.current = false;
      setSaving(false);
      void refresh();
    }
  }, [refresh]);

  const apply = useCallback(async (action: Action) => (await perform(action))?.id ?? null, [perform]);

  return { workspace, refresh, apply, perform, saving, connectionError, actionError, dismissError: () => setActionError('') };
}
