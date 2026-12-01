import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Folder, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { workspaceApi } from '@/workspace';

type Project = { directory: string; title: string };

export function ProjectPicker({ current, onClose }: { current?: string; onClose: () => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [mode, setMode] = useState<'recent' | 'folder' | 'create'>('recent');
  const [query, setQuery] = useState('');
  const [value, setValue] = useState('');
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const shown = projects?.filter(({ title, directory }) => (title + ' ' + directory).toLowerCase().includes(query.toLowerCase().trim()));
  useEffect(() => {
    const request = new AbortController();
    void fetch(workspaceApi('projects'), { signal: request.signal }).then(async (response) => {
      if (!response.ok) throw new Error('Could not list the projects.');
      setProjects((await response.json() as { projects: Project[] }).projects);
    }).catch((reason: unknown) => { if (!request.signal.aborted) { setProjects([]); setError(reason instanceof Error ? reason.message : 'Could not list the projects.'); } });
    return () => request.abort();
  }, []);

  function open(directory: string) {
    if (directory === current) { onClose(); return; }
    const target = new URL(window.location.href);
    target.searchParams.set('project', directory);
    target.hash = '';
    window.location.assign(target);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!value.trim() || busy || mode === 'recent') return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(workspaceApi('projects'), { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'folder' ? { operation: 'open', directory: value } : { operation: 'create', title: value, directory: folder.trim() || undefined }) });
      const result = await response.json() as Project & { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Could not open the project.');
      setProjects((existing) => [...(existing ?? []).filter(({ directory }) => directory !== result.directory), result]);
      open(result.directory);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open the project.'); }
    finally { setBusy(false); }
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}><DialogContent className="wide-dialog">
    <DialogHeader><DialogTitle>Projects</DialogTitle><DialogDescription>Open a workspace on this computer.</DialogDescription></DialogHeader>
    <div className="project-modes" role="group" aria-label="Project actions">
      {([['recent', 'Browse'], ['folder', 'Open folder'], ['create', 'New project']] as const).map(([id, label]) =>
        <Button key={id} size="sm" variant="ghost" disabled={busy} aria-pressed={mode === id} onClick={() => { setMode(id); setValue(''); setError(''); }}>{label}</Button>)}
    </div>
    {mode === 'recent' ? <>
      <Input value={query} autoFocus aria-label="Find a project" placeholder="Find a project…" onChange={(event) => setQuery(event.target.value)} />
      <div className="project-list">
        {shown?.map((project) => <Button key={project.directory} size="sm" variant="ghost" className="project-choice" onClick={() => open(project.directory)}>
          <Folder /><span><strong>{project.title}</strong><small>{project.directory}</small></span>{project.directory === current ? 'Open' : <ArrowRight />}
        </Button>)}
        {shown?.length === 0 && <p className="muted-copy">{query ? 'No matching projects.' : 'Create a project or open an existing folder.'}</p>}
        {!shown && <p className="muted-copy" role="status">Finding projects…</p>}
      </div>
    </> : <form className="layout-form" onSubmit={(event) => void submit(event)}>
      <label className="field-label">{mode === 'folder' ? 'Full project folder path' : 'Project name'}<Input key={mode} autoFocus required value={value}
        maxLength={mode === 'folder' ? 2500 : 150} onChange={(event) => setValue(event.target.value)} /></label>
      {mode === 'create' && <label className="field-label">Existing code folder (optional)<Input value={folder} maxLength={2500} onChange={(event) => setFolder(event.target.value)} /></label>}
      <Button type="submit" disabled={!value.trim() || busy}>{mode === 'folder' ? <><Folder />Open project</> : <><Plus />Create project</>}</Button>
    </form>}
    {error && <p className="workspace-error" role="alert">{error}</p>}
  </DialogContent></Dialog>;
}
