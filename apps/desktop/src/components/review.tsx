import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, Minus, PanelRightClose, Pencil, Plus, SquareCheckBig } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { diagramDiff, stageLabels, type DiagramDocument, type Proposal, type Task } from '../../../../packages/core/src/workspace.ts';
import type { Action } from '../../../../packages/core/src/workflow.ts';

export function ProposalInspector({ proposal, linked, selected, onSelect, onOpenTask, onApprove, onRequest, onClose, disabled }: {
  proposal: Proposal; linked: Task[]; selected: string | null; onSelect: (id: string, removed: boolean) => void;
  onOpenTask: (id: string) => void; onApprove: () => void; onRequest: () => void; onClose: () => void; disabled: boolean;
}) {
  const before = proposal.original ?? proposal.target;
  const model = proposal.proposed?.model;
  const changes = before && model ? diagramDiff(before.model, model) : null;
  const changed = changes ? (['added', 'changed', 'removed'] as const).flatMap((change) => [
    ...changes.nodes[change].map(({ id, text }) => ({ id, label: text, change, edge: false })),
    ...changes.edges[change].map(({ id, from, to, label }) => {
      const nodes = change === 'removed' ? before?.model.nodes : model?.nodes;
      const endpoint = (id: string) => nodes?.find((node) => node.id === id)?.text ?? id;
      return { id, label: endpoint(from) + ' → ' + endpoint(to) + (label ? ' · ' + label : ''), change, edge: true };
    }),
  ]) : [];
  const selectedNode = model?.nodes.find(({ id }) => id === selected) ?? before?.model.nodes.find(({ id }) => id === selected);
  const selectedChange = changed.find(({ id }) => id === selected);
  const open = proposal.status === 'open';

  return (
    <aside className="review-panel" aria-labelledby="review-heading">
      <div className="review-top">
        <h2 id="review-heading">Review proposal</h2>
        <span className="proposal-id" title={proposal.id}>{proposal.id === 'prop-014' ? 'P-014' : proposal.id.slice(0, 13)}</span>
        <Button variant="ghost" size="icon-sm" title="Hide proposal" aria-label="Hide proposal" onClick={onClose}><PanelRightClose /></Button>
      </div>
      <div className="review-body">
        <h3>{proposal.title}</h3>
        <div className="author-line"><span className="author-avatar" aria-hidden="true">{proposal.author[0]}</span><strong>{proposal.author}</strong></div>
        {proposal.summary && <p className="proposal-summary">{proposal.summary}</p>}
        {proposal.issue && <p className="workspace-error" role="alert">{proposal.issue}</p>}
        <Separator />
        <section className="review-section" aria-labelledby="changes-heading">
          <h4 id="changes-heading">Changes</h4>
          {changed.map(({ id, label, change }) => {
            const Icon = change === 'added' ? Plus : change === 'removed' ? Minus : Pencil;
            return <Button key={id} variant="outline" className="review-row" aria-pressed={selected === id}
              title={change + ': ' + label} onClick={() => onSelect(id, change === 'removed')}>
              <Icon className={change + '-icon'} /><span>{label}</span>
            </Button>;
          })}
          {!changed.length && <p className="muted-copy">{model ? 'Diagram metadata or layout changed.' : 'The proposed diagram is unavailable.'}</p>}
        </section>
        <Separator />
        <section className="review-section" aria-labelledby="linked-task-heading">
          <h4 id="linked-task-heading">{linked.length > 1 ? 'Linked tasks' : 'Linked task'}</h4>
          {linked.map((task) => <Button key={task.id} variant="outline" className="review-row" onClick={() => onOpenTask(task.id)}>
            <SquareCheckBig /><span>{task.title}</span><Badge variant="secondary" className="stage-badge" data-stage={task.status}>{stageLabels[task.status]}</Badge>
          </Button>)}
          {!linked.length && <p className="muted-copy">No task is linked.</p>}
        </section>
        {(selectedNode || selectedChange) && (
          <div className="element-details" aria-live="polite">
            <strong>{selectedNode?.text ?? selectedChange?.label}</strong>
            <p><code>{proposal.target?.id}#{selected}</code></p>
          </div>
        )}
      </div>
      <div className="review-actions">
        {open && (
          <>
            <Button onClick={onApprove} disabled={disabled || !!proposal.issue || !proposal.proposed}>Approve proposal</Button>
            <Button variant="outline" onClick={onRequest} disabled={disabled}>Request changes</Button>
          </>
        )}
        {proposal.status === 'accepted' && (
          <>
            <p className="decision-message" role="status"><Check />Proposal approved</p>
            {linked[0] && <Button onClick={() => onOpenTask(linked[0].id)}>Open linked task<ArrowRight /></Button>}
          </>
        )}
        {proposal.status === 'rejected' && (
          <div className="feedback-result" role="status"><strong>Changes requested</strong>{proposal.feedback && <p>{proposal.feedback}</p>}</div>
        )}
        {['partial', 'superseded'].includes(proposal.status) && <p className="muted-copy">{proposal.status === 'partial' ? 'Partially accepted' : 'Superseded'}</p>}
      </div>
    </aside>
  );
}

export function RequestChanges({ proposal, onClose, onSave, error, saving }: {
  proposal: Proposal; onClose: () => void; onSave: (action: Action) => Promise<string | null>; error: string; saving: boolean;
}) {
  const [feedback, setFeedback] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await onSave({ type: 'request-changes', proposal: proposal.id, base: proposal.hash, contentBase: proposal.proposed?.hash, feedback });
    if (saved) onClose();
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Request changes</DialogTitle><DialogDescription>Save feedback for {proposal.title} in the project.</DialogDescription></DialogHeader>
        <form className="feedback-form" onSubmit={(event) => void submit(event)}>
          <Textarea aria-label="Review feedback" value={feedback} maxLength={6000} placeholder="What should the author change?" onChange={(event) => setFeedback(event.target.value)} />
          {error && <p className="workspace-error" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving || !feedback.trim()}>Save feedback</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewProposal({ diagram, drafts, onClose, onSave, error, saving }: {
  diagram: DiagramDocument; drafts: Task[]; onClose: () => void;
  onSave: (action: Action) => Promise<string | null>; error: string; saving: boolean;
}) {
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [label, setLabel] = useState('');
  const [parent, setParent] = useState('');
  const [task, setTask] = useState('');
  const chosen = drafts.find(({ id }) => id === task);
  const source = diagram.model.nodes.find(({ id }) => id === parent);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const node = 'node-' + crypto.randomUUID();
    const model = {
      ...diagram.model,
      nodes: [...diagram.model.nodes, { id: node, type: 'service', text: label.trim() }],
      edges: source ? [...diagram.model.edges, { id: 'edge-' + crypto.randomUUID(), from: source.id, to: node }] : diagram.model.edges,
    };
    const id = await onSave({ type: 'propose', target: diagram.id, base: diagram.hash, title, summary, task: task || undefined, content: { model } });
    if (id) onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
      <DialogContent className="wide-dialog">
        <DialogHeader><DialogTitle>New diagram proposal</DialogTitle><DialogDescription>Add a node and send the updated diagram for review.</DialogDescription></DialogHeader>
        <form className="feedback-form" onSubmit={(event) => void submit(event)}>
          <label>Proposal title<Input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={150} /></label>
          <label>Summary<Input value={summary} onChange={(event) => setSummary(event.target.value)} required maxLength={6000} /></label>
          <label>New node name<Input value={label} onChange={(event) => setLabel(event.target.value)} required maxLength={150} /></label>
          {!!diagram.model.nodes.length && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="outline">{source ? 'Connect from ' + source.text : 'Connect from an existing node (optional)'}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start"><DropdownMenuRadioGroup value={parent} onValueChange={setParent}>
              <DropdownMenuRadioItem value="">No connection</DropdownMenuRadioItem>
              {diagram.model.nodes.map(({ id, text }) => <DropdownMenuRadioItem key={id} value={id}>{text}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup></DropdownMenuContent>
          </DropdownMenu>}
          {!!drafts.length && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button type="button" variant="outline">{chosen ? chosen.title : 'Link a Draft task (optional)'}</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start"><DropdownMenuRadioGroup value={task} onValueChange={setTask}>
              <DropdownMenuRadioItem value="">No linked task</DropdownMenuRadioItem>
              {drafts.map(({ id, title }) => <DropdownMenuRadioItem key={id} value={id}>{title}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup></DropdownMenuContent>
          </DropdownMenu>}
          {error && <p className="workspace-error" role="alert">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving || !title.trim() || !summary.trim() || !label.trim()}>Submit proposal</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
