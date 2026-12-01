import { useEffect, useState } from 'react';
import { Clipboard, Columns2, PanelRightOpen, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DiagramCanvas } from '@/components/diagram';
import { NewProposal, ProposalInspector, RequestChanges } from '@/components/review';
import { Explorer, StatusBar, Titlebar, type Screen } from '@/components/shell';
import { TaskBoard } from '@/components/task-board';
import { useWorkspace } from '@/workspace';
import { markdownSections, type DiagramDocument, type Proposal } from '../../../packages/core/src/workspace.ts';

type DiagramVersion = 'current' | 'proposed' | 'before';

export function App() {
  const { workspace, refresh, apply, saving, connectionError, actionError, dismissError } = useWorkspace();
  const [screen, setScreen] = useState<Screen>('diagram');
  const [inspector, setInspector] = useState(false);
  const [version, setVersion] = useState<DiagramVersion>('current');
  const [selected, setSelected] = useState<string | null>(null);
  const [diagramId, setDiagramId] = useState<string>();
  const [noteId, setNoteId] = useState<string>();
  const [proposalId, setProposalId] = useState<string>();
  const [taskId, setTaskId] = useState<string | null>(null);
  const [request, setRequest] = useState<Proposal | null>(null);
  const [newProposal, setNewProposal] = useState<DiagramDocument | null>(null);
  const [connect, setConnect] = useState(false);
  const projectTitle = workspace?.project.title;

  useEffect(() => { document.title = projectTitle ? 'Athena — ' + projectTitle : 'Athena'; }, [projectTitle]);

  const titlebar = <Titlebar workspace={workspace ?? undefined} onRefresh={() => void refresh()} onConnect={() => setConnect(true)} />;
  if (!workspace) return <div className="app-shell">
    {titlebar}
    <main className="workspace-start" aria-live="polite">
      <h1>{connectionError ? 'Workspace unavailable' : 'Opening workspace…'}</h1>
      {connectionError && <><p>{connectionError}</p><Button onClick={() => void refresh()}>Try again</Button></>}
    </main>
  </div>;

  const pending = workspace.proposals.find(({ status, target }) => status === 'open' && (!diagramId || target?.id === diagramId));
  const proposal = (proposalId ? workspace.proposals.find(({ id }) => id === proposalId) : null) ?? pending;
  const diagram = workspace.diagrams.find(({ id }) => id === diagramId) ?? proposal?.target ?? workspace.diagrams[0];
  const note = workspace.documents.find(({ id, type }) => type === 'doc' && id === noteId) ??
    workspace.documents.find(({ type }) => type === 'doc');
  const showReview = screen === 'diagram' && inspector && !!proposal && (!proposal.target || proposal.target.id === diagram?.id);
  const comparing = showReview && !!proposal?.proposed;
  const canShowBefore = comparing && !!proposal?.original && diagram?.hash !== proposal.original.hash;
  const activeVersion = comparing && (version !== 'before' || canShowBefore) ? version : 'current';
  const original = proposal?.original?.model ?? diagram?.model;
  const activeDiagram = activeVersion === 'proposed' ? proposal?.proposed?.model : activeVersion === 'before' ? original : diagram?.model;
  const linked = proposal ? workspace.tasks.filter(({ links }) => links.includes(proposal.id)) : [];
  const currentPath = screen === 'board' ? 'tasks/' : screen === 'notes' ? note?.path : diagram?.path;
  const busy = saving || !!connectionError;
  const error = connectionError || actionError;

  function navigate(next: Screen, id?: string) {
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
  }

  function openReview(id: string) {
    const entry = workspace?.proposals.find((item) => item.id === id);
    if (entry) setDiagramId(entry.target?.id);
    setProposalId(id);
    setScreen('diagram');
    setInspector(true);
    setVersion('proposed');
    setSelected(null);
    dismissError();
  }

  async function approve() {
    if (!proposal?.proposed) return;
    const id = await apply({ type: 'approve', proposal: proposal.id, base: proposal.hash, contentBase: proposal.proposed.hash });
    if (id) { setProposalId(id); setVersion('current'); setSelected(null); }
  }

  return (
    <div className="app-shell">
      {titlebar}
      <div className="workspace-content">
        {error && <div className="workspace-banner" role="alert"><span>{error}</span>
          {connectionError ? <Button size="sm" variant="outline" onClick={() => void refresh()}>Reconnect</Button>
            : <Button size="icon-sm" variant="ghost" aria-label="Dismiss error" onClick={dismissError}><X /></Button>}
        </div>}
        <div className="workspace-shell" data-inspector={showReview}>
          <Explorer workspace={workspace} screen={screen} selected={screen === 'notes' ? note?.id : diagram?.id}
            proposal={showReview ? proposal?.id : undefined} navigate={navigate} openReview={openReview} />
          <main className="editor">
            {screen === 'diagram' && (
              <>
                <div className="editor-toolbar">
                  <span>Diagrams {diagram && <><span className="crumb-divider">/</span> <strong>{diagram.title}</strong></>}</span>
                  <div className="toolbar-actions">
                    {!inspector && proposal && <Button variant="outline" size="sm" onClick={() => openReview(proposal.id)}><PanelRightOpen />Review proposal</Button>}
                    <Button variant="outline" size="sm" onClick={() => navigate('board')}><Columns2 />Task board</Button>
                  </div>
                </div>
                {diagram && original && activeDiagram ? <>
                  <div className="editor-heading diagram-heading">
                    <div><h1>{diagram.title}</h1>{diagram.description && <p>{diagram.description}</p>}</div>
                    {comparing && <ToggleGroup type="single" variant="outline" spacing={0} value={activeVersion} onValueChange={(value) => {
                      if (value === 'current' || value === 'proposed' || value === 'before') { setVersion(value); setSelected(null); }
                    }} aria-label="Diagram version" className="version-toggle">
                      {activeVersion === 'before' && <ToggleGroupItem value="before" aria-label="Diagram before proposal">Before</ToggleGroupItem>}
                      <ToggleGroupItem value="current" aria-label="Current diagram">Current</ToggleGroupItem>
                      <ToggleGroupItem value="proposed" aria-label="Proposed diagram">Proposed</ToggleGroupItem>
                    </ToggleGroup>}
                  </div>
                  <DiagramCanvas key={diagram.id + ':' + activeVersion} id="diagram-canvas" current={original} visible={activeDiagram}
                    version={activeVersion} showChanges={activeVersion === 'proposed'} selected={selected} onSelect={setSelected}
                    editing={activeVersion === 'current' ? {
                      base: diagram.hash, saving: busy,
                      save: (change) => apply({ type: 'edit-node', target: diagram.id, ...change }),
                      propose: () => { dismissError(); setNewProposal(diagram); },
                    } : undefined} />
                </> : <div className="workspace-start"><h1>No diagram available</h1><p>Open a valid Markdown diagram from the project.</p></div>}
              </>
            )}
            {screen === 'board' && <TaskBoard workspace={workspace} selectedId={taskId} selectedDiagram={diagram?.id} onSelect={setTaskId}
              onAction={apply} onReview={openReview} onDiagram={() => navigate('diagram')} saving={busy} error={actionError} clearError={dismissError} />}
            {screen === 'notes' && (
              <>
                <div className="editor-toolbar"><span>Docs {note && <><span className="crumb-divider">/</span><strong>{note.title}</strong></>}</span></div>
                <div className="editor-heading"><h1>{note?.title ?? 'No docs'}</h1></div>
                {note && <article className="notes-body">
                  {markdownSections(note.body).map(({ title, text }, index) => <section key={index}>{title && <h2>{title}</h2>}<p>{text}</p></section>)}
                </article>}
              </>
            )}
          </main>
          {showReview && proposal && <ProposalInspector proposal={proposal} linked={linked} selected={selected}
            onSelect={(id, removed) => { setVersion(removed ? canShowBefore ? 'before' : 'current' : 'proposed'); setSelected(id); }}
            onOpenTask={(id) => { setTaskId(id); navigate('board'); }}
            onApprove={() => void approve()} onRequest={() => { dismissError(); setRequest(proposal); }}
            onClose={() => setInspector(false)} disabled={busy} />}
        </div>
      </div>
      <StatusBar workspace={workspace} path={currentPath ?? 'project.md'} saving={saving} connected={!connectionError} />
      {request && <RequestChanges proposal={request} onClose={() => { setRequest(null); dismissError(); }}
        onSave={async (action) => { const id = await apply(action); if (id) setProposalId(id); return id; }} saving={busy} error={actionError} />}
      {newProposal && <NewProposal diagram={newProposal} drafts={workspace.tasks.filter(({ status }) => status === 'draft')}
        onClose={() => { setNewProposal(null); dismissError(); }}
        onSave={async (action) => { const id = await apply(action); if (id) openReview(id); return id; }} saving={busy} error={actionError} />}
      {connect && <ConnectAgent root={workspace.directory} onClose={() => setConnect(false)} />}
    </div>
  );
}

function ConnectAgent({ root, onClose }: { root: string; onClose: () => void }) {
  const [copied, setCopied] = useState('');
  const command = 'pnpm athena --root ' + JSON.stringify(root.replaceAll('\\', '/')) + ' --agent Codex task next';
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="wide-dialog">
      <DialogHeader><DialogTitle>Connect an agent</DialogTitle><DialogDescription>Run this command from the Athena checkout to find approved work in this project.</DialogDescription></DialogHeader>
      <pre className="copy-command">{command}</pre>
      <p className="muted-copy">For an MCP client, launch the Athena stdio server with this project directory as its root.</p>
      <DialogFooter><span role="status">{copied}</span><Button variant="outline" onClick={async () => {
        try { await navigator.clipboard.writeText(command); setCopied('Copied'); }
        catch { setCopied('Select the command to copy it.'); }
      }}><Clipboard />Copy command</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
