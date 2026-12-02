import { useEffect, useState } from 'react';
import { Clipboard, GitPullRequest, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DiagramCanvas } from '@/components/diagram';
import { DocumentSurface, documentDraftChanged, newDocument, startDocumentDraft, type DocumentDraft } from '@/components/documents';
import { JumpDialog } from '@/components/jump';
import { LayoutReview, LayoutSurface, NewLayout, useLayoutAutosave, type LayoutBlockDraft } from '@/components/layouts';
import { ProjectPicker } from '@/components/projects';
import { ProposalInspector, RequestChanges } from '@/components/review';
import { Explorer, StatusBar, Titlebar, type Screen } from '@/components/shell';
import { TaskBoard } from '@/components/task-board';
import { useWorkspace, workspaceApi } from '@/workspace';
import type { Document, Proposal } from '../../../packages/core/src/workspace.ts';
import type { LayoutViewport } from '../../../packages/core/src/layout.ts';
import type { Action } from '../../../packages/core/src/workflow.ts';

type DiagramVersion = 'current' | 'proposed' | 'before';
type DiagramHistory = { hash: string; past: string[]; future: string[] };

export function App() {
  const { workspace, refresh, apply, perform, saving, connectionError, actionError, dismissError } = useWorkspace();
  const [screen, setScreen] = useState<Screen>('diagram');
  const [inspector, setInspector] = useState(false);
  const [version, setVersion] = useState<DiagramVersion>('current');
  const [selected, setSelected] = useState<string | null>(null);
  const [diagramId, setDiagramId] = useState<string>();
  const [noteId, setNoteId] = useState<string>();
  const [noteDrafts, setNoteDrafts] = useState<Record<string, DocumentDraft>>({});
  const [layoutId, setLayoutId] = useState<string>();
  const [layoutBlock, setLayoutBlock] = useState<string>();
  const [layoutTab, setLayoutTab] = useState<'block' | 'work'>('block');
  const [layoutPreviewDevice, setLayoutPreviewDevice] = useState<LayoutViewport>();
  const [blockDrafts, setBlockDrafts] = useState<Record<string, LayoutBlockDraft>>({});
  useLayoutAutosave(workspace, saving || !!connectionError, blockDrafts, setBlockDrafts, perform);
  const [creatingLayout, setCreatingLayout] = useState<{ brief?: Document } | null>(null);
  const [proposalId, setProposalId] = useState<string>();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [request, setRequest] = useState<Proposal | null>(null);
  const [connect, setConnect] = useState(false);
  const [jump, setJump] = useState(false);
  const [pickProject, setPickProject] = useState(false);
  const [histories, setHistories] = useState<Record<string, DiagramHistory>>({});
  const projectTitle = workspace?.project.title;
  const hasDrafts = Object.values(noteDrafts).some(documentDraftChanged) || Object.keys(blockDrafts).length > 0;

  useEffect(() => { document.title = projectTitle ? 'Athena — ' + projectTitle : 'Athena'; }, [projectTitle]);
  useEffect(() => {
    if (!hasDrafts) return;
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', prevent);
    return () => window.removeEventListener('beforeunload', prevent);
  }, [hasDrafts]);
  useEffect(() => {
    if (!projectTitle) return;
    const shortcut = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.key.toLowerCase() !== 'k' || event.defaultPrevented) return;
      event.preventDefault();
      setJump((open) => !open);
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [projectTitle]);

  if (!workspace) return <div className="app-shell">
    <Titlebar onRefresh={() => void refresh(true)} onConnect={() => setConnect(true)} onProjects={() => setPickProject(true)} />
    <main className="workspace-start" aria-live="polite">
      <h1>{connectionError ? 'Workspace unavailable' : 'Opening workspace…'}</h1>
      {connectionError && <><p>{connectionError}</p><Button onClick={() => void refresh(true)}>Try again</Button></>}
    </main>
    {pickProject && <ProjectPicker onClose={() => setPickProject(false)} />}
  </div>;

  const pending = workspace.proposals.find(({ status, target, screen }) => status === 'open' && !screen && (!diagramId || target?.id === diagramId));
  const proposal = (proposalId ? workspace.proposals.find(({ id }) => id === proposalId) : null) ?? pending;
  const diagram = workspace.diagrams.find(({ id }) => id === diagramId) ?? proposal?.target ?? workspace.diagrams[0];
  const note = noteId === newDocument ? undefined : workspace.documents.find(({ id, type }) => type === 'doc' && id === noteId) ??
    (noteId && noteDrafts[noteId] ? undefined : workspace.documents.find(({ type }) => type === 'doc'));
  const noteKey = noteId === newDocument || (noteId && noteDrafts[noteId]) ? noteId : note?.id;
  const documentDraft = noteKey ? noteDrafts[noteKey] : undefined;
  const layout = workspace.layouts.find(({ id }) => id === layoutId) ?? workspace.layouts[0];
  const showReview = screen === 'diagram' && inspector && !!proposal && !proposal.screen && (!proposal.target || proposal.target.id === diagram?.id);
  const layoutReview = screen === 'layout' && inspector && proposal?.screen ? proposal : undefined;
  const waitingReview = !showReview && pending?.target?.id === diagram?.id ? pending : undefined;
  const comparing = showReview && !!proposal?.proposed;
  const canShowBefore = comparing && !!proposal?.original && diagram?.hash !== proposal.original.hash;
  const activeVersion = comparing && (version !== 'before' || canShowBefore) ? version : 'current';
  const original = proposal?.original?.model ?? diagram?.model;
  const activeDiagram = activeVersion === 'proposed' ? proposal?.proposed?.model : activeVersion === 'before' ? original : diagram?.model;
  const linked = proposal ? workspace.tasks.filter(({ links }) => links.includes(proposal.id)) : [];
  const currentPath = screen === 'board' ? 'tasks/' : screen === 'notes' ? note?.path ?? 'docs/' : screen === 'layout' ? layout?.path ?? 'layouts/' : diagram?.path;
  const busy = saving || !!connectionError;
  const error = connectionError || actionError;
  const savedHistory = diagram ? histories[diagram.id] : undefined;
  const history = savedHistory?.hash === diagram?.hash ? savedHistory : undefined;

  function navigate(next: Screen, id?: string, previewDevice?: LayoutViewport) {
    setScreen(next);
    dismissError();
    if (next === 'diagram') {
      if (id) setDiagramId(id);
      setProposalId(undefined);
      setSelected(null);
      setInspector(false);
      setVersion('current');
    }
    if (next === 'notes' && id) setNoteId(id);
    if (next === 'layout') {
      if (id) setLayoutId(id);
      setLayoutBlock(undefined);
      setLayoutTab('block');
      setLayoutPreviewDevice(previewDevice);
      setInspector(false);
      setProposalId(undefined);
    }
    if (next === 'board') setTaskId(id ?? null);
  }

  function newDoc() {
    setNoteDrafts((all) => all[newDocument] ? all : { ...all, [newDocument]: startDocumentDraft() });
    navigate('notes', newDocument);
  }

  function clearDocDraft(key: string) {
    setNoteDrafts((all) => { const next = { ...all }; delete next[key]; return next; });
  }

  async function saveDoc() {
    if (!noteKey || !documentDraft) return;
    const { base, title, markdown, originalMarkdown } = documentDraft;
    const saved = await apply(base ? { type: 'edit-doc', target: noteKey, base, title, markdown: markdown === originalMarkdown ? undefined : markdown }
      : { type: 'create-doc', title, markdown });
    if (saved) {
      clearDocDraft(noteKey);
      setNoteId((active) => !active || active === noteKey ? saved : active);
    }
  }

  function openReview(id: string) {
    const entry = workspace?.proposals.find((item) => item.id === id);
    if (entry?.screen) {
      navigate('layout', entry.screen.target.id);
      setProposalId(id);
      setInspector(true);
      return;
    }
    if (entry) setDiagramId(entry.target?.id);
    setProposalId(id);
    setScreen('diagram');
    setInspector(true);
    setVersion('proposed');
    setSelected(null);
    dismissError();
  }

  async function approve() {
    const proposed = proposal?.screen?.proposed ?? proposal?.proposed;
    if (!proposal || !proposed) return;
    const id = await apply({ type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposed.hash });
    if (id) { setProposalId(id); setVersion('current'); setSelected(null); }
  }

  async function saveDiagram(action: Extract<Action, { type: 'edit-node' | 'move-node' | 'remove-node' | 'edit-connector' }>) {
    if (!diagram) return null;
    const before = diagram;
    const result = await perform(action);
    const after = result?.workspace.diagrams.find(({ id }) => id === before.id);
    if (after && before.hash !== after.hash) setHistories((all) => ({
      ...all, [before.id]: {
        hash: after.hash, past: [...(all[before.id]?.hash === before.hash ? all[before.id].past : []), before.text].slice(-20), future: [],
      },
    }));
    return result?.id ?? null;
  }

  async function restoreDiagram(direction: 'undo' | 'redo') {
    if (!diagram || !history || busy) return false;
    const saved = direction === 'undo' ? history.past.at(-1) : history.future.at(-1);
    if (!saved) return false;
    const result = await perform({ type: 'restore-diagram', target: diagram.id, base: history.hash, text: saved });
    const restored = result?.workspace.diagrams.find(({ id }) => id === diagram.id);
    if (!restored) return false;
    setHistories((all) => ({ ...all, [diagram.id]: direction === 'undo'
      ? { hash: restored.hash, past: history.past.slice(0, -1), future: [...history.future, diagram.text] }
      : { hash: restored.hash, past: [...history.past, diagram.text], future: history.future.slice(0, -1) },
    }));
    setSelected(null);
    return true;
  }

  return (
    <div className="app-shell">
      <div className="workspace-content">
        {error && <div className="workspace-banner" role="alert"><span>{error}</span>
          {connectionError ? <Button size="sm" variant="outline" onClick={() => void refresh(true)}>Reconnect</Button>
            : <Button size="icon-sm" variant="ghost" aria-label="Dismiss error" onClick={dismissError}><X /></Button>}
        </div>}
        <div className="workspace-shell" data-inspector={showReview}>
          <Explorer workspace={workspace} screen={screen} selected={screen === 'notes' ? note?.id : screen === 'layout' ? layout?.id : diagram?.id}
            proposal={showReview || layoutReview ? proposal?.id : undefined} navigate={navigate} openReview={openReview}
            onJump={() => setJump(true)} onRefresh={() => void refresh(true)} onConnect={() => setConnect(true)} onNewDoc={newDoc} onNewLayout={() => setCreatingLayout({})}
            onProjects={() => setPickProject(true)} />
          <main className="editor">
            {screen === 'diagram' && (
              <>
                <header className="surface-bar">
                  <div className="surface-title"><h1>{diagram?.title ?? 'Diagrams'}</h1>{diagram?.description && <p>{diagram.description}</p>}</div>
                  {(showReview || waitingReview) && <div className="toolbar-actions">
                    {showReview && <Button variant="ghost" size="icon-sm" className="mobile-review-close" aria-label="Close review" onClick={() => setInspector(false)}><X /></Button>}
                    {waitingReview && <Button variant="outline" size="sm" className="review-trigger" aria-label="Review changes"
                      onClick={() => openReview(waitingReview.id)}><GitPullRequest /><span>Review changes</span></Button>}
                  </div>}
                </header>
                {diagram && original && activeDiagram ? <>
                  {comparing && <div className="review-version-bar"><ToggleGroup type="single" variant="outline" spacing={0} value={activeVersion} onValueChange={(value) => {
                      if (value === 'current' || value === 'proposed' || value === 'before') { setVersion(value); setSelected(null); }
                    }} aria-label="Diagram version" className="version-toggle">
                      {canShowBefore && <ToggleGroupItem value="before" aria-label="Diagram before proposal">Before</ToggleGroupItem>}
                      <ToggleGroupItem value="current" aria-label="Current diagram">Current</ToggleGroupItem>
                      <ToggleGroupItem value="proposed" aria-label="Proposed diagram">Proposed</ToggleGroupItem>
                    </ToggleGroup></div>}
                  <DiagramCanvas key={diagram.id + ':' + activeVersion} id="diagram-canvas" current={original} visible={activeDiagram}
                    showChanges={activeVersion === 'proposed'} selected={selected} onSelect={setSelected}
                    editing={activeVersion === 'current' && !showReview ? {
                      base: diagram.hash, saving: busy,
                      save: (change) => saveDiagram({ type: 'edit-node', target: diagram.id, ...change }),
                      move: (change) => saveDiagram({ type: 'move-node', target: diagram.id, ...change }),
                      remove: (base, node) => saveDiagram({ type: 'remove-node', target: diagram.id, base, node }),
                      connector: (base, change) => saveDiagram({ type: 'edit-connector', target: diagram.id, base, change }),
                      canUndo: !!history?.past.length, canRedo: !!history?.future.length, restore: restoreDiagram,
                    } : undefined} />
                </> : <div className="workspace-start"><h2>No diagram available</h2><p>Start planning a screen, or switch to another project.</p>
                  <div className="toolbar-actions"><Button onClick={() => setCreatingLayout({})}>New screen</Button>
                    <Button variant="outline" onClick={() => setPickProject(true)}>Projects</Button></div></div>}
              </>
            )}
            {screen === 'board' && <TaskBoard workspace={workspace} selectedId={taskId} selectedDiagram={diagram?.id} onSelect={setTaskId}
              onAction={apply} onReview={openReview} onCloseTask={() => setTaskId(null)} saving={busy} error={actionError} clearError={dismissError}
              onArtifact={(type, id, anchor) => { navigate(type === 'doc' ? 'notes' : type, id); if (type === 'layout') setLayoutBlock(anchor); }} />}
            {screen === 'notes' && <DocumentSurface key={(noteKey ?? 'docs') + (documentDraft ? ':edit' : '')} doc={note} draft={documentDraft} onNew={newDoc}
              saving={busy} onLayout={(brief) => setCreatingLayout({ brief })} onEdit={() => {
                if (note) { setNoteId(note.id); setNoteDrafts((all) => ({ ...all, [note.id]: startDocumentDraft(note) })); }
              }} onChange={(draft) => { if (noteKey) setNoteDrafts((all) => ({ ...all, [noteKey]: draft })); }} onSave={saveDoc}
              onDiscard={() => { if (noteKey) clearDocDraft(noteKey); if (noteId === newDocument) setNoteId(undefined); dismissError(); }} />}
            {screen === 'layout' && (layoutReview ? <LayoutReview key={layoutReview.id} proposal={layoutReview} busy={busy}
              onApprove={() => void approve()} onRequest={() => { dismissError(); setRequest(layoutReview); }} onClose={() => setInspector(false)}
              onOpenWorkPlan={() => { navigate('layout', layoutReview.screen?.target.id); setLayoutTab('work'); }} /> :
              <LayoutSurface workspace={workspace} layout={layout} block={layoutBlock} initialTab={layoutTab} previewDevice={layoutPreviewDevice} save={apply} saving={busy} error={actionError}
                blockDrafts={blockDrafts} onDraft={(keys, draft) => setBlockDrafts((all) => {
                  const next = { ...all };
                  for (const key of keys) {
                    if (draft) next[key] = draft;
                    else delete next[key];
                  }
                  return next;
                })}
                onCreate={() => setCreatingLayout({})} onDoc={(id) => navigate('notes', id)} onScreen={(id, device) => navigate('layout', id, device)}
                onTask={(id) => navigate('board', id)} onConnect={() => setConnect(true)} />)}
          </main>
          {showReview && proposal && <ProposalInspector proposal={proposal} linked={linked} selected={selected}
            onSelect={(id, removed) => { setVersion(removed ? canShowBefore ? 'before' : 'current' : 'proposed'); setSelected(id); }}
            onOpenTask={(id) => navigate('board', id)}
            onApprove={() => void approve()} onRequest={() => { dismissError(); setRequest(proposal); }}
            onClose={() => setInspector(false)} disabled={busy} />}
        </div>
      </div>
      <StatusBar workspace={workspace} path={currentPath ?? 'project.md'} saving={saving} connected={!connectionError} dirty={hasDrafts} />
      {creatingLayout && <NewLayout brief={creatingLayout.brief} saving={busy} onClose={() => setCreatingLayout(null)} onSave={async (action) => {
        const saved = await apply(action);
        if (saved) navigate('layout', saved);
        return saved;
      }} />}
      {request && <RequestChanges proposal={request} onClose={() => { setRequest(null); dismissError(); }}
        onSave={async (action) => { const id = await apply(action); if (id) setProposalId(id); return id; }} saving={busy} error={actionError} />}
      {connect && <ConnectAgent onClose={() => setConnect(false)} />}
      {pickProject && <ProjectPicker current={workspace.directory} onClose={() => setPickProject(false)} />}
      {jump && <JumpDialog workspace={workspace} close={() => setJump(false)} choose={(destination) => {
        if (destination.kind === 'proposal') openReview(destination.id);
        else if (destination.kind === 'task') navigate('board', destination.id);
        else if (destination.kind === 'new-doc') newDoc();
        else if (destination.kind === 'new-layout') setCreatingLayout({});
        else navigate(destination.kind, destination.kind === 'board' ? undefined : destination.id);
      }} />}
    </div>
  );
}

type AgentConnection = { command: string; platform: string; configuration: string };

function ConnectAgent({ onClose }: { onClose: () => void }) {
  const [connection, setConnection] = useState<AgentConnection>();
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(workspaceApi('agent-connection'), { signal: controller.signal });
        if (!response.ok) throw new Error('Could not load the agent connection for this project.');
        const connection = await response.json() as AgentConnection;
        if (!controller.signal.aborted) setConnection(connection);
      } catch (problem) {
        if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : String(problem));
      }
    })();
    return () => controller.abort();
  }, [attempt]);
  async function copy(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setCopied(label + ' copied'); }
    catch { setCopied('Clipboard unavailable. Select the command to copy it.'); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="wide-dialog">
      <DialogHeader><DialogTitle>Connect an agent</DialogTitle><DialogDescription>Connect this project once to send screens for review, claim queued tasks, and report check results.</DialogDescription></DialogHeader>
      {connection ? <>
        <p className="muted-copy">Run this in {connection.platform === 'win32' ? 'PowerShell' : 'your terminal'}, then start a new Codex chat. For another MCP client, use the MCP settings below.</p>
        <pre className="copy-command">{connection.command}</pre>
        <DialogFooter><Button variant="outline" onClick={() => void copy(connection.configuration, 'MCP settings')}>Copy MCP settings</Button>
          <Button onClick={() => void copy(connection.command, 'Codex command')}><Clipboard />Copy Codex command</Button></DialogFooter>
        <span role="status" className="muted-copy">{copied}</span>
      </> : error ? <><p role="alert">{error}</p><DialogFooter><Button variant="outline" onClick={() => { setError(''); setAttempt((value) => value + 1); }}>Retry</Button></DialogFooter></>
        : <p role="status" className="muted-copy">Loading connection…</p>}
    </DialogContent>
  </Dialog>;
}
