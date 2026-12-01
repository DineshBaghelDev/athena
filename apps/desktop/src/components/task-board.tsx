import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Circle, Clipboard, FileText, FlaskConical, LockKeyhole, Plus, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { contextPack, stageLabels, stages, type Check as RunCheck, type Task, type Workspace } from '../../../../packages/core/src/workspace.ts';
import { availableToClaim, blockedBy, canVerify, claimExpired, latestRun, verificationSteps, type Action } from '../../../../packages/core/src/workflow.ts';

type Saver = (action: Action) => Promise<string | null>;
type FormState = { onClose: () => void; onSave: Saver; saving: boolean; error: string };

export function TaskBoard({ workspace, selectedId, selectedDiagram, onSelect, onAction, onReview, onDiagram, saving, error, clearError }: {
  workspace: Workspace; selectedId: string | null; selectedDiagram?: string; onSelect: (id: string) => void;
  onAction: Saver; onReview: (id: string) => void; onDiagram: () => void; saving: boolean; error: string; clearError: () => void;
}) {
  const [packOpen, setPackOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runTask, setRunTask] = useState<Task | null>(null);
  const [copyStatus, setCopyStatus] = useState('');
  const tasks = workspace.tasks;
  const selected = tasks.find(({ id }) => id === selectedId) ?? tasks.find(({ status }) => status === 'doing' || status === 'review') ??
    tasks.find(({ status }) => status === 'ready') ?? tasks.find(({ status }) => status === 'draft') ?? tasks[0];
  const run = selected ? latestRun(workspace, selected.id) : null;
  const blocked = selected ? blockedBy(workspace, selected).map((id) => tasks.find((task) => task.id === id)?.title ?? id) : [];
  const proposal = workspace.proposals.find(({ id, status }) => status === 'open' && selected?.links.includes(id));
  const pack = selected ? contextPack(workspace, selected.id) : null;
  const formProps = { saving, error, onSave: onAction };

  async function copyPack() {
    if (!pack) return;
    try { await navigator.clipboard.writeText(pack); setCopyStatus('Copied'); }
    catch { setCopyStatus('Select the text to copy it.'); }
  }

  return (
    <>
      <div className="editor-toolbar">
        <span>Tasks <span className="crumb-divider">/</span> <strong>Task board</strong></span>
        <div className="toolbar-actions">
          <Button size="sm" variant="outline" onClick={onDiagram}><ArrowLeft />Diagrams</Button>
          <Button size="sm" onClick={() => { clearError(); setCreating(true); }}><Plus />New task</Button>
        </div>
      </div>
      <div className="editor-heading"><div><h1>Task board</h1><p>Approve work, hand it off, and verify the results.</p></div></div>
      <div className="board-body">
        <div className="board-columns" aria-label="Tasks by status">
          {stages.map((stage) => {
            const items = tasks.filter(({ status }) => status === stage).sort((a, b) => a.order - b.order);
            return <section className="board-column" key={stage} aria-label={stageLabels[stage]}>
              <h2><Circle className="stage-dot" data-stage={stage} />{stageLabels[stage]}<span>{items.length}</span></h2>
              {items.map((task) => (
                <Button variant="outline" className="task-card" aria-pressed={selected?.id === task.id} key={task.id} onClick={() => onSelect(task.id)}>
                  <strong>{task.title}</strong><span>{task.priority} priority{task.claim && ' · ' + task.claim.by}</span>
                </Button>
              ))}
            </section>;
          })}
        </div>
        {selected && <section className="task-detail" aria-labelledby="selected-task-title">
          <div className="task-detail-top"><div><h2 id="selected-task-title">{selected.title}</h2><code>{selected.id}</code></div>
            <Badge variant="secondary" className="stage-badge" data-stage={selected.status}>{stageLabels[selected.status]}</Badge></div>
          {selected.requirement && <p>{selected.requirement}</p>}
          {!!blocked.length && <p className="task-dependency"><LockKeyhole />Waiting for {blocked.join(', ')}</p>}
          {selected.claim && <p className="run-notice">{claimExpired(selected) ? 'Expired claim' : 'Claimed'} by {selected.claim.by}</p>}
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
          <div className="task-actions">
            <Button variant="outline" onClick={() => { setCopyStatus(''); setPackOpen(true); }}><FileText />View context pack</Button>
            {selected.status === 'draft' && (proposal
              ? <Button onClick={() => onReview(proposal.id)}>Review proposal<ArrowRight /></Button>
              : <Button disabled={saving} onClick={() => void onAction({ type: 'ready', task: selected.id, base: selected.hash })}>Mark Ready</Button>)}
            {availableToClaim(workspace, selected) &&
              <Button disabled={saving} onClick={() => void onAction({ type: 'claim', task: selected.id, base: selected.hash })}>Claim task</Button>}
            {selected.status === 'doing' && selected.claim && <>
              <Button onClick={() => { clearError(); setRunTask(selected); }}>Record run</Button>
              <Button variant="outline" disabled={saving} onClick={() => void onAction({ type: 'release', task: selected.id, base: selected.hash })}>Release claim</Button>
            </>}
            {selected.status === 'review' && <Button disabled={saving || !canVerify(workspace, selected)}
              onClick={() => void onAction({ type: 'verify', task: selected.id, base: selected.hash })}>Verify and mark done<Check /></Button>}
            {selected.status === 'done' && <span className="decision-message"><Check />{run ? 'Verified' : 'Done'}</span>}
          </div>
        </section>}
      </div>
      <Dialog open={packOpen} onOpenChange={setPackOpen}>
        <DialogContent className="context-dialog">
          <DialogHeader><DialogTitle>Context pack</DialogTitle><DialogDescription>Markdown for {selected?.title} from the current workspace.</DialogDescription></DialogHeader>
          <pre>{pack}</pre>
          <DialogFooter><span role="status">{copyStatus}</span><Button variant="outline" onClick={() => void copyPack()}><Clipboard />Copy context</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      {creating && <NewTask {...formProps} diagram={selectedDiagram} onClose={() => setCreating(false)} onSave={async (action) => {
        const id = await onAction(action);
        if (id) onSelect(id);
        return id;
      }} />}
      {runTask && <RecordRun {...formProps} task={runTask} onClose={() => setRunTask(null)} />}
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

function RecordRun({ task, onClose, onSave, saving, error }: FormState & { task: Task }) {
  const [summary, setSummary] = useState('');
  const [results, setResults] = useState<Record<string, RunCheck['result']>>({});
  const steps = verificationSteps(task);
  const outcomes = [{ value: 'passed', label: 'Pass' }, { value: 'failed', label: 'Fail' }, { value: 'not-run', label: 'Not run' }] as const;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onSave({ type: 'record-run', task: task.id, base: task.hash, summary,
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
