import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Circle, FileText, FlaskConical, LockKeyhole, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { workspace } from '@/workspace';
import { contextPack, stageLabels, stages } from '../../../../packages/core/src/workspace.ts';
import { sessionTasks, type Action, type Session } from '../../../../packages/core/src/workflow.ts';

export function TaskBoard({ session, selectedId, onSelect, onAction, onReview }: {
  session: Session;
  selectedId: string;
  onSelect: (id: string) => void;
  onAction: (action: Action) => void;
  onReview: () => void;
}) {
  const [packOpen, setPackOpen] = useState(false);
  const tasks = sessionTasks(workspace, session);
  const selected = tasks.find(({ id }) => id === selectedId) ?? tasks[0];
  const linked = selected.id === workspace.linkedTask.id;
  const run = linked ? session.run : null;
  const pendingDependency = selected.depends_on.find((id) => tasks.find((task) => task.id === id)?.status !== 'done');

  return (
    <>
      <div className="editor-toolbar"><span>Tasks <span className="crumb-divider">/</span> <strong>Task board</strong></span><Button variant="outline" size="sm" onClick={onReview}><ArrowLeft />Review proposal</Button></div>
      <div className="editor-heading"><div><h1>Task board</h1><p>Follow approved work from Draft to Done.</p></div></div>
      <div className="board-body">
        <div className="board-columns" aria-label="Tasks by status">
          {stages.map((stage) => {
            const items = tasks.filter(({ status }) => status === stage);
            return <section className="board-column" key={stage} aria-label={stageLabels[stage]}>
              <h2><Circle className="stage-dot" data-stage={stage} />{stageLabels[stage]}<span>{items.length}</span></h2>
              {items.map((task) => (
                <Button variant="outline" className="task-card" aria-pressed={selected.id === task.id} key={task.id} onClick={() => onSelect(task.id)}>
                  <strong>{task.title}</strong><span>{task.priority} priority</span>
                </Button>
              ))}
            </section>;
          })}
        </div>
        <section className="task-detail" aria-labelledby="selected-task-title">
          <div className="task-detail-top"><div><h2 id="selected-task-title">{selected.title}</h2><code>{selected.id}</code></div><Badge variant="secondary" className="stage-badge" data-stage={selected.status}>{stageLabels[selected.status]}</Badge></div>
          {selected.requirement && <p>{selected.requirement}</p>}
          {pendingDependency && <p className="task-dependency"><LockKeyhole />Waiting for {tasks.find(({ id }) => id === pendingDependency)?.title}</p>}
          <Separator />
          <h3>Acceptance criteria</h3>
          <ul className="criteria-list">
            {selected.acceptance.map((criterion, index) => {
              const result = run?.results[index];
              return <li key={criterion}>{result ? result.passed ? <Check className="pass-icon" /> : <X /> : <Circle />}<span>{criterion}</span></li>;
            })}
          </ul>
          {run && <p className="run-notice"><FlaskConical />Simulated run reported by {run.agent} · {run.results.filter(({ passed }) => passed).length}/{run.results.length} checks passed</p>}
          <div className="task-actions">
            <Button variant="outline" onClick={() => setPackOpen(true)}><FileText />View context pack</Button>
            {linked && session.stage === 'draft' && <Button onClick={onReview}>Review proposal<ArrowRight /></Button>}
            {linked && session.stage === 'ready' && <Button onClick={() => onAction({ type: 'claim', agent: workspace.proposal.author })}>Simulate agent claim</Button>}
            {linked && session.stage === 'doing' && <Button onClick={() => onAction({ type: 'record-run', results: selected.acceptance.map(() => true) })}>Report demo checks</Button>}
            {linked && session.stage === 'review' && <Button onClick={() => onAction({ type: 'verify' })} disabled={!run?.results.every(({ passed }) => passed)}>Verify and mark done<Check /></Button>}
            {linked && session.stage === 'done' && <span className="decision-message"><Check />Verified</span>}
          </div>
        </section>
      </div>
      <Dialog open={packOpen} onOpenChange={setPackOpen}>
        <DialogContent className="context-dialog">
          <DialogHeader><DialogTitle>Context pack</DialogTitle><DialogDescription>Scoped Markdown for {selected.title}.</DialogDescription></DialogHeader>
          <pre>{contextPack(workspace, selected.id, session.proposal === 'accepted')}</pre>
        </DialogContent>
      </Dialog>
    </>
  );
}
