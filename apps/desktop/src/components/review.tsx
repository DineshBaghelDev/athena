import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, PanelRightClose, Plus, SquareCheckBig } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { workspace } from '@/workspace';
import { addedElements, stageLabels } from '../../../../packages/core/src/workspace.ts';
import type { Session } from '../../../../packages/core/src/workflow.ts';

const { proposal, linkedTask, currentDiagram, proposedDiagram } = workspace;
const changes = addedElements(currentDiagram, proposedDiagram);
const newNode = changes.nodes[0];
const workerRoute = changes.edges[0];
const routeSource = proposedDiagram.nodes.find(({ id }) => id === workerRoute.from)!;
const routeTarget = proposedDiagram.nodes.find(({ id }) => id === workerRoute.to)!;

export function ProposalInspector({ session, selected, onSelect, onOpenTask, onApprove, onRequest, onClose }: {
  session: Session;
  selected: string | null;
  onSelect: (id: string) => void;
  onOpenTask: () => void;
  onApprove: () => void;
  onRequest: () => void;
  onClose: () => void;
}) {
  const selectedNode = proposedDiagram.nodes.find(({ id }) => id === selected);
  const selectedEdge = proposedDiagram.edges.find(({ id }) => id === selected);
  return (
    <aside className="review-panel" aria-labelledby="review-heading">
      <div className="review-top">
        <h2 id="review-heading">Review proposal</h2>
        <span className="proposal-id">{proposal.id.replace('prop-', 'P-')}</span>
        <Button variant="ghost" size="icon-sm" title="Hide proposal" aria-label="Hide proposal" onClick={onClose}><PanelRightClose /></Button>
      </div>
      <div className="review-body">
        <h3>{proposal.title}</h3>
        <div className="author-line"><span className="author-avatar" aria-hidden="true">{proposal.author[0]}</span><strong>{proposal.author}</strong><span>·</span><span>Agent</span></div>
        <p className="proposal-summary">{proposal.sections.find(({ title }) => title === 'Summary')?.text}</p>
        <Separator />
        <section className="review-section" aria-labelledby="changes-heading">
          <h4 id="changes-heading">Changes</h4>
          <Button variant="outline" className="review-row" aria-pressed={selected === newNode.id} onClick={() => onSelect(newNode.id)}><Plus className="added-icon" />{newNode.text}</Button>
          <Button variant="outline" className="review-row" aria-pressed={selected === 'retry-route'} onClick={() => onSelect('retry-route')}><ArrowRight />{routeSource.text.replace('Analytics worker', 'Worker')} to {routeTarget.text.toLowerCase()}</Button>
        </section>
        <Separator />
        <section className="review-section" aria-labelledby="linked-task-heading">
          <h4 id="linked-task-heading">Linked task</h4>
          <Button variant="outline" className="review-row" onClick={onOpenTask}>
            <SquareCheckBig /><span>{linkedTask.title}</span><Badge variant="secondary" className="stage-badge" data-stage={session.stage}>{stageLabels[session.stage]}</Badge>
          </Button>
        </section>
        {(selectedNode || selectedEdge?.label || selected === 'retry-route') && (
          <div className="element-details" aria-live="polite">
            {selectedNode ? <><strong>{selectedNode.text}</strong><p>{selectedNode.meta?.description ?? selectedNode.type} <span>·</span> <code>{workspace.diagram.id}#{selectedNode.id}</code></p></>
              : <><strong>{selectedEdge?.label ?? 'Retry routing'}</strong><p>Transient failures enter the retry queue. Queued events return to the worker for another attempt.</p></>}
          </div>
        )}
      </div>
      <div className="review-actions">
        {session.proposal === 'open' && (
          <>
            <Button title="Approve proposal (A)" onClick={onApprove}>Approve proposal</Button>
            <Button title="Request changes (R)" variant="outline" onClick={onRequest}>Request changes</Button>
          </>
        )}
        {session.proposal === 'accepted' && (
          <>
            <p className="decision-message" role="status"><Check />Proposal approved</p>
            <Button onClick={onOpenTask}>Open linked task<ArrowRight /></Button>
          </>
        )}
        {session.proposal === 'changes-requested' && (
          <div className="feedback-result" role="status"><strong>Changes requested</strong><p>{session.feedback}</p></div>
        )}
      </div>
    </aside>
  );
}

export function RequestChanges({ open, onOpenChange, onRequest }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRequest: (feedback: string) => void;
}) {
  const [feedback, setFeedback] = useState('');
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!feedback.trim()) return;
    onRequest(feedback);
    setFeedback('');
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setFeedback(''); onOpenChange(next); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Request changes</DialogTitle>
          <DialogDescription>Leave feedback on {proposal.title}. Its linked task will stay in Draft.</DialogDescription>
        </DialogHeader>
        <form className="feedback-form" onSubmit={submit}>
          <Textarea aria-label="Review feedback" value={feedback} maxLength={1000} placeholder="What should the agent change?" onChange={(event) => setFeedback(event.target.value)} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setFeedback(''); onOpenChange(false); }}>Cancel</Button>
            <Button type="submit" disabled={!feedback.trim()}>Send feedback</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
