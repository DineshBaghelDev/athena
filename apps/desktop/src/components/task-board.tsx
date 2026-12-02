import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Circle, Clipboard, FileText, FlaskConical, LockKeyhole, Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Kanban } from '@/components/kanban';
import { contextPack, stageLabels, type Check as RunCheck, type Task, type TaskStage, type Workspace } from '../../../../packages/core/src/workspace.ts';
import { availableToClaim, blockedBy, canVerify, claimExpired, latestRun, taskMoveProblem, verificationSteps, type Action } from '../../../../packages/core/src/workflow.ts';

type Saver = (action: Action) => Promise<string | null>;
type FormState = { onClose: () => void; onSave: Saver; saving: boolean; error: string };

export function TaskBoard({ workspace, selectedId, selectedDiagram, onSelect, onAction, onReview, onCloseTask, saving, error, clearError, onArtifact }: {
  workspace: Workspace; selectedId: string | null; selectedDiagram?: string; onSelect: (id: string) => void;
  onAction: Saver; onReview: (id: string) => void; onCloseTask: () => void; saving: boolean; error: string; clearError: () => void;
  onArtifact: (type: 'diagram' | 'layout' | 'doc', id: string, anchor?: string) => void;
}) {
  const [packOpen, setPackOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runTask, setRunTask] = useState<{ task: Task; before?: string } | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [moveError, setMoveError] = useState('');
  const tasks = workspace.tasks;
  const selected = tasks.find(({ id }) => id === selectedId);
  useEffect(() => {
    if (!selectedId || packOpen || creating || runTask) return;
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      onCloseTask();
      requestAnimationFrame(() => document.getElementById('kanban-' + selectedId)?.focus({ preventScroll: true }));
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [selectedId, onCloseTask, packOpen, creating, runTask]);
  const run = selected ? latestRun(workspace, selected.id) : null;
  const blocked = selected ? blockedBy(workspace, selected).map((id) => tasks.find((task) => task.id === id)?.title ?? id) : [];
  const proposal = workspace.proposals.find(({ id, status }) => status === 'open' && selected?.links.includes(id));
  const pack = selected ? contextPack(workspace, selected.id) : null;
  const artifacts = (selected?.links ?? []).flatMap((ref) => {
    const [id, anchor] = ref.split('#');
    const entry = workspace.documents.find((doc) => doc.id === id);
    return entry && (entry.type === 'doc' || entry.type === 'layout' || entry.type === 'diagram') ? [{ ref, id, anchor, title: entry.title, type: entry.type }] : [];
  });
  const formProps = { saving, error, onSave: onAction };

  async function copyPack() {
    if (!pack) return;
    try { await navigator.clipboard.writeText(pack); setCopyStatus('Copied'); }
    catch { setCopyStatus('Select the text to copy it.'); }
  }

  async function move(task: Task, stage: TaskStage, before: string | undefined, keyboard: boolean) {
    setMoveError('');
    clearError();
    if (stage === 'review' && task.status === 'doing' && task.claim) {
      setRunTask({ task, before });
      return;
    }
    const problem = taskMoveProblem(workspace, task, stage);
    if (problem) { setMoveError(problem.message); return; }
    await onAction({ type: 'move-task', task: task.id, base: task.hash, stage, before });
    if (keyboard) requestAnimationFrame(() => document.getElementById('kanban-' + task.id)?.focus({ preventScroll: true }));
  }

  return (
    <>
      <header className="surface-bar">
        <div className="surface-title"><h1>Task board</h1></div>
        <Button size="sm" onClick={() => { clearError(); setMoveError(''); setCreating(true); }}><Plus />New task</Button>
      </header>
      <div className="board-body" data-detail={!!selected}>
        <Kanban workspace={workspace} selected={selected?.id} disabled={saving} onSelect={(id) => { setMoveError(''); onSelect(id); }} onMove={move} />
        {moveError && <div className="board-notice" role="alert"><span>{moveError}</span>
          <Button size="icon-xs" variant="ghost" onClick={() => setMoveError('')} aria-label="Dismiss move error"><X /></Button></div>}
        {selected && <aside className="task-detail" aria-labelledby="selected-task-title">
          <header className="task-panel-bar"><span>Task details</span>
            <Button size="icon-sm" variant="ghost" aria-label="Close task" title="Close task" onClick={() => {
              onCloseTask(); requestAnimationFrame(() => document.getElementById('kanban-' + selected.id)?.focus({ preventScroll: true }));
            }}><X /></Button></header>
          <div className="task-detail-body">
          <div className="task-detail-top"><div><h2 id="selected-task-title">{selected.title}</h2><code>{selected.id}</code></div>
            <Badge variant="secondary" className="stage-badge" data-stage={selected.status}>{stageLabels[selected.status]}</Badge></div>
          {selected.requirement && <p>{selected.requirement}</p>}
          {!!blocked.length && <p className="task-dependency"><LockKeyhole />Waiting for {blocked.join(', ')}</p>}
          {selected.claim && <p className="run-notice">{claimExpired(selected) ? 'Expired claim' : 'Claimed'} by {selected.claim.by}</p>}
          {!!artifacts.length && <div className="task-artifacts" aria-label="Linked planning files">{artifacts.map(({ ref, id, anchor, title, type }) =>
            <Button key={ref} size="sm" variant="ghost" onClick={() => onArtifact(type, id, anchor)}><FileText />{title}<ArrowRight /></Button>)}</div>}
          <Separator />
          <h3>Acceptance criteria</h3>
          <ul className="criteria-list">
            {selected.acceptance.map((criterion, index) => {
              const check = run?.verify.find(({ step }) => step === criterion);
              return <li key={index}>
                {check?.result === 'passed' ? <Check className="pass-icon" aria-label="Passed" /> :
                  check?.result === 'failed' ? <X aria-label="Failed" /> : <Circle aria-label="Not run" />}
                <span>{criterion}</span>
              </li>;
            })}
          </ul>
          {run && <section className="recorded-run" aria-label="Latest run">
            <h3><FlaskConical />Latest run by {run.agent}</h3>
            <p>{run.body}</p>
            <ul className="criteria-list">
              {run.verify.map(({ step, result, excerpt }) => <li key={step}><strong>{result}</strong><span>{step}{excerpt && ' — ' + excerpt}</span></li>)}
            </ul>
          </section>}
          </div>
          <div className="task-actions">
            <Button variant="outline" onClick={() => { setCopyStatus(''); setPackOpen(true); }}><FileText />View context pack</Button>
            {selected.status === 'draft' && (proposal
              ? <Button onClick={() => onReview(proposal.id)}>Review changes<ArrowRight /></Button>
              : <Button disabled={saving} onClick={() => void onAction({ type: 'ready', task: selected.id, base: selected.hash })}>Mark Ready</Button>)}
            {availableToClaim(workspace, selected) &&
              <Button disabled={saving} onClick={() => void onAction({ type: 'claim', task: selected.id, base: selected.hash })}>Claim task</Button>}
            {selected.status === 'doing' && selected.claim && <>
              <Button onClick={() => { clearError(); setRunTask({ task: selected }); }}>Record run</Button>
              <Button variant="outline" disabled={saving} onClick={() => void onAction({ type: 'release', task: selected.id, base: selected.hash })}>Release claim</Button>
            </>}
            {selected.status === 'review' && <Button disabled={saving || !canVerify(workspace, selected)}
              onClick={() => void onAction({ type: 'verify', task: selected.id, base: selected.hash })}>Verify and mark done<Check /></Button>}
            {selected.status === 'done' && <span className="decision-message"><Check />{run ? 'Verified' : 'Done'}</span>}
          </div>
        </aside>}
      </div>
      <Dialog open={packOpen} onOpenChange={setPackOpen}>
        <DialogContent className="context-dialog">
          <DialogHeader><DialogTitle>Context pack</DialogTitle><DialogDescription>Markdown for {selected?.title} from the current workspace.</DialogDescription></DialogHeader>
          <pre>{pack}</pre>
          <DialogFooter><span role="status">{copyStatus}</span><Button variant="outline" onClick={() => void copyPack()}><Clipboard />Copy context</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {creating && <NewTask {...formProps} diagram={selectedDiagram} onClose={() => setCreating(false)} />}
      {runTask && <RecordRun {...formProps} {...runTask} onClose={() => setRunTask(null)} />}
    </>
  );
}

function NewTask({ diagram, onClose, onSave, saving, error }: FormState & { diagram?: string }) {
  const [title, setTitle] = useState('');
  const [requirements, setRequirements] = useState('');
  const [criteria, setCriteria] = useState('');
  const acceptance = criteria.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave({ type: 'create-task', title, requirements, acceptance, diagram })) onClose();
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent>
      <DialogHeader><DialogTitle>New task</DialogTitle><DialogDescription>Save a Draft with clear completion criteria.</DialogDescription></DialogHeader>
      <form className="feedback-form" onSubmit={(event) => void submit(event)}>
        <label>Task title<Input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={150} /></label>
        <label>Requirements (optional)<Textarea value={requirements} onChange={(event) => setRequirements(event.target.value)} maxLength={6000} /></label>
        <label>Acceptance criteria<Textarea value={criteria} onChange={(event) => setCriteria(event.target.value)} required placeholder="One criterion per line" /></label>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving || !title.trim() || !acceptance.length}>Create task</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function RecordRun({ task, before, onClose, onSave, saving, error }: FormState & { task: Task; before?: string }) {
  const [summary, setSummary] = useState('');
  const [results, setResults] = useState<Record<string, RunCheck['result']>>({});
  const steps = verificationSteps(task);
  const outcomes = [{ value: 'passed', label: 'Pass' }, { value: 'failed', label: 'Fail' }, { value: 'not-run', label: 'Not run' }] as const;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave({ type: 'record-run', task: task.id, base: task.hash, summary, before,
      checks: steps.map((step) => ({ step, result: results[step] ?? 'not-run' })) })) onClose();
  }

  return <Dialog open onOpenChange={(open) => { if (!open && !saving) onClose(); }}>
    <DialogContent className="wide-dialog">
      <DialogHeader><DialogTitle>Record a run</DialogTitle><DialogDescription>Enter the results you observed for {task.title}. Passing runs move the task to Review.</DialogDescription></DialogHeader>
      <form className="feedback-form" onSubmit={(event) => void submit(event)}>
        <label>What did you verify?<Textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={6000} required /></label>
        <div className="run-checks">
          {steps.map((step, index) => <div key={step}>
            <p id={'run-step-' + index}>{step}</p>
            <ToggleGroup type="single" variant="outline" spacing={0} value={results[step] ?? 'not-run'} aria-labelledby={'run-step-' + index}
              onValueChange={(value) => { if (value) setResults((prior) => ({ ...prior, [step]: value as RunCheck['result'] })); }}>
              {outcomes.map(({ value, label }) => <ToggleGroupItem value={value} key={value}>{label}</ToggleGroupItem>)}
            </ToggleGroup>
          </div>)}
        </div>
        {error && <p className="workspace-error" role="alert">{error}</p>}
        <DialogFooter><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving || !summary.trim() || !steps.length}>Save run</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
