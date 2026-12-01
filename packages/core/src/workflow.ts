import { contextPack, type TaskStage, type Workspace } from './workspace.ts';

export type Run = { agent: string; results: { criterion: string; passed: boolean }[] };
export type Session = {
  proposal: 'open' | 'accepted' | 'changes-requested';
  stage: TaskStage;
  feedback: string;
  claim: string | null;
  run: Run | null;
};

export type Action =
  | { type: 'approve' }
  | { type: 'request-changes'; feedback: string }
  | { type: 'claim'; agent: string }
  | { type: 'record-run'; results: boolean[] }
  | { type: 'verify' }
  | { type: 'reset' };

export function initialSession(workspace: Workspace): Session {
  return { proposal: 'open', stage: workspace.linkedTask.status, feedback: '', claim: null, run: null };
}

export function sessionTasks(workspace: Workspace, session: Session) {
  return workspace.tasks.map((task) => task.id === workspace.linkedTask.id ? { ...task, status: session.stage } : task);
}

export function nextTask(workspace: Workspace, session: Session) {
  const tasks = sessionTasks(workspace, session);
  const done = new Set(tasks.filter(({ status }) => status === 'done').map(({ id }) => id));
  return tasks.find((task) => task.status === 'ready' && task.depends_on.every((dependency) => done.has(dependency))) ?? null;
}

export function advance(workspace: Workspace, session: Session, action: Action): Session {
  switch (action.type) {
    case 'approve': {
      const task = workspace.linkedTask;
      const hasDependencies = task.depends_on.every((id) => workspace.tasks.some((entry) => entry.id === id));
      if (session.proposal !== 'open' || !task.title || !task.acceptance.length || !hasDependencies) return session;
      return { ...session, proposal: 'accepted', stage: 'ready' };
    }
    case 'request-changes':
      if (session.proposal !== 'open' || !action.feedback.trim()) return session;
      return { ...session, proposal: 'changes-requested', feedback: action.feedback.trim() };
    case 'claim':
      if (!action.agent.trim() || nextTask(workspace, session)?.id !== workspace.linkedTask.id) return session;
      return { ...session, stage: 'doing', claim: action.agent.trim() };
    case 'record-run':
      if (session.stage !== 'doing' || !session.claim || action.results.length !== workspace.linkedTask.acceptance.length) {
        return session;
      }
      return {
        ...session, stage: 'review', claim: null,
        run: {
          agent: session.claim,
          results: workspace.linkedTask.acceptance.map((criterion, index) => ({ criterion, passed: action.results[index] })),
        },
      };
    case 'verify':
      if (session.stage !== 'review' || !session.run?.results.every(({ passed }) => passed)) return session;
      return { ...session, stage: 'done' };
    case 'reset':
      return initialSession(workspace);
  }
}

export function demoWorkflow(workspace: Workspace) {
  const draft = initialSession(workspace);
  const approved = advance(workspace, draft, { type: 'approve' });
  const claim = advance(workspace, approved, { type: 'claim', agent: workspace.proposal.author });
  const review = advance(workspace, claim, {
    type: 'record-run', results: workspace.linkedTask.acceptance.map(() => true),
  });
  const done = advance(workspace, review, { type: 'verify' });
  return {
    task: workspace.linkedTask.id,
    transitions: [draft.stage, approved.stage, claim.stage, review.stage, done.stage],
    context: contextPack(workspace, workspace.linkedTask.id, approved.proposal === 'accepted'),
    run: done.run,
  };
}
