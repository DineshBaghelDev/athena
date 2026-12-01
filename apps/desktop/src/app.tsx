import { useEffect, useReducer, useState } from 'react';
import { Columns2, PanelRightOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DiagramCanvas } from '@/components/diagram';
import { ProposalInspector, RequestChanges } from '@/components/review';
import { Explorer, StatusBar, Titlebar, type Screen } from '@/components/shell';
import { TaskBoard } from '@/components/task-board';
import { workspace } from '@/workspace';
import { advance, initialSession } from '../../../packages/core/src/workflow.ts';
import { markdownSections } from '../../../packages/core/src/workspace.ts';

type DiagramVersion = 'current' | 'proposed';

export function App() {
  const [screen, setScreen] = useState<Screen>('diagram');
  const [inspector, setInspector] = useState(true);
  const [version, setVersion] = useState<DiagramVersion>('proposed');
  const [selected, setSelected] = useState<string | null>(null);
  const [task, setTask] = useState(workspace.linkedTask.id);
  const [requestOpen, setRequestOpen] = useState(false);
  const [session, dispatch] = useReducer(advance.bind(null, workspace), workspace, initialSession);
  const showReview = screen === 'diagram' && inspector;

  function openReview() {
    setScreen('diagram');
    setInspector(true);
  }

  function approve() {
    dispatch({ type: 'approve' });
    setVersion('current');
    setSelected(null);
  }

  function reset() {
    dispatch({ type: 'reset' });
    openReview();
    setVersion('proposed');
    setSelected(null);
    setTask(workspace.linkedTask.id);
    setRequestOpen(false);
  }

  useEffect(() => {
    if (!showReview || session.proposal !== 'open' || requestOpen) return;
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey ||
        (target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select, [role="menuitem"]')))) return;
      if (event.key.toLowerCase() === 'a') approve();
      if (event.key.toLowerCase() === 'r') setRequestOpen(true);
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [showReview, session.proposal, requestOpen]);

  const visibleDiagram = version === 'proposed' || session.proposal === 'accepted' ? workspace.proposedDiagram : workspace.currentDiagram;
  return (
    <div className="app-shell">
      <Titlebar onReset={reset} />
      <div className="workspace-shell" data-inspector={showReview}>
        <Explorer screen={screen} session={session} inspector={inspector} navigate={setScreen} openReview={openReview} />
        <main className="editor">
          {screen === 'diagram' && (
            <>
              <div className="editor-toolbar">
                <span>Diagrams <span className="crumb-divider">/</span> <strong>{workspace.diagram.title}</strong></span>
                <div className="toolbar-actions">
                  {!inspector && <Button variant="outline" size="icon-sm" title="Show proposal" aria-label="Show proposal" onClick={openReview}><PanelRightOpen /></Button>}
                  <Button variant="outline" size="sm" onClick={() => setScreen('board')}><Columns2 />Task board</Button>
                </div>
              </div>
              <div className="editor-heading">
                <div><h1>{workspace.diagram.title}</h1><p>{workspace.diagram.body.split('\n')[0]}</p></div>
                <ToggleGroup type="single" variant="outline" spacing={0} value={version} onValueChange={(value) => {
                  if (value === 'current' || value === 'proposed') { setVersion(value); setSelected(null); }
                }} aria-label="Diagram version" className="version-toggle">
                  <ToggleGroupItem value="current" aria-label="Current diagram">Current</ToggleGroupItem>
                  <ToggleGroupItem value="proposed" aria-label="Proposed diagram">Proposed</ToggleGroupItem>
                </ToggleGroup>
              </div>
              <DiagramCanvas id="ingestion-canvas" current={workspace.currentDiagram} visible={visibleDiagram}
                showChanges={version === 'proposed'} selected={selected} onSelect={setSelected} />
            </>
          )}
          {screen === 'board' && <TaskBoard session={session} selectedId={task} onSelect={setTask} onAction={dispatch} onReview={openReview} />}
          {screen === 'notes' && (
            <>
              <div className="editor-toolbar"><span>Docs <span className="crumb-divider">/</span> <strong>{workspace.notes.title}</strong></span></div>
              <div className="editor-heading"><h1>{workspace.notes.title}</h1></div>
              <article className="notes-body">
                {markdownSections(workspace.notes.body).map(({ title, text }) => <section key={title}>{title && <h2>{title}</h2>}<p>{text}</p></section>)}
              </article>
            </>
          )}
        </main>
        {showReview && <ProposalInspector session={session} selected={selected}
          onSelect={(id) => { setVersion('proposed'); setSelected(id); }}
          onOpenTask={() => { setTask(workspace.linkedTask.id); setScreen('board'); }}
          onApprove={approve} onRequest={() => setRequestOpen(true)} onClose={() => setInspector(false)} />}
      </div>
      <StatusBar screen={screen} session={session} />
      <RequestChanges open={requestOpen} onOpenChange={setRequestOpen} onRequest={(feedback) => {
        dispatch({ type: 'request-changes', feedback });
        setRequestOpen(false);
      }} />
    </div>
  );
}
