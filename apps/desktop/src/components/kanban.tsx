import { useState } from 'react';
import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor,
  useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { BadgeCheck, Circle, CircleCheck, CircleDot, GripVertical, LockKeyhole, Timer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { blockedBy, stageTasks, taskMoveProblem } from '../../../../packages/core/src/workflow.ts';
import { stageLabels, stages, type Task, type TaskStage, type Workspace } from '../../../../packages/core/src/workspace.ts';

type DropTarget = { stage: TaskStage; card?: string };
type MoveCard = (task: Task, stage: TaskStage, before: string | undefined, keyboard: boolean) => Promise<void>;
type Placement = { task: Task; stage: TaskStage; before?: string };
const stageIcons = { draft: Circle, ready: CircleDot, doing: Timer, review: BadgeCheck, done: CircleCheck };

const locateDrop: CollisionDetection = (args) => {
  const pointer = args.pointerCoordinates;
  if (!pointer) return closestCorners(args);
  const column = pointerWithin(args).find(({ id }) => String(id).startsWith('column:'));
  if (!column) return [];
  const stage = column.data?.droppableContainer.data.current?.stage;
  let nearest = column.id;
  let distance = Infinity;
  for (const { id, data } of args.droppableContainers) {
    if (!data.current?.card || data.current.stage !== stage) continue;
    const rect = args.droppableRects.get(id);
    if (!rect) continue;
    const candidate = Math.abs(pointer.y - (rect.top + rect.height / 2));
    if (candidate < distance) { nearest = id; distance = candidate; }
  }
  return [{ id: nearest, data: { pointerY: pointer.y } }];
};

export function Kanban({ workspace, selected, disabled, onSelect, onMove }: {
  workspace: Workspace; selected?: string; disabled: boolean;
  onSelect: (task: string) => void; onMove: MoveCard;
}) {
  const [dragged, setDragged] = useState<Task | null>(null);
  const [hover, setHover] = useState<Placement | null>(null);
  const [pending, setPending] = useState<Placement | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] },
    }),
  );

  function getPlacement(event: DragMoveEvent | DragEndEvent): Placement | null {
    const task = dragged;
    const target = event.over?.data.current as DropTarget | undefined;
    if (!task || disabled || !target || target.card === task.id) return null;
    const keyboard = event.activatorEvent instanceof KeyboardEvent;
    let before: string | undefined;

    if (target.card && event.over) {
      const column = stageTasks(workspace, target.stage);
      const cards = column.filter(({ id }) => id !== task.id);
      const index = cards.findIndex(({ id }) => id === target.card);
      if (index < 0) return null;
      const pointerY = event.collisions?.find(({ id }) => id === event.over?.id)?.data?.pointerY as number | undefined;
      const after = keyboard ? task.status === target.stage && column.findIndex(({ id }) => id === task.id) < column.findIndex(({ id }) => id === target.card) :
        pointerY !== undefined && pointerY > event.over.rect.top + event.over.rect.height / 2;
      before = cards[index + (after ? 1 : 0)]?.id;
    }

    return { task, stage: target.stage, before };
  }

  function updateHover(event: DragMoveEvent) {
    const next = getPlacement(event);
    setHover((prior) => prior?.stage === next?.stage && prior?.before === next?.before ? prior : next);
  }

  function finish(event: DragEndEvent) {
    const placement = getPlacement(event);
    setDragged(null);
    setHover(null);
    if (!placement) return;
    const { task, stage, before } = placement;
    if (!taskMoveProblem(workspace, task, stage)) setPending(placement);
    void onMove(task, stage, before, event.activatorEvent instanceof KeyboardEvent).finally(() => setPending(null));
  }

  function cardsIn(stage: TaskStage) {
    const cards = stageTasks(workspace, stage);
    if (!pending) return cards;
    const remaining = cards.filter(({ id }) => id !== pending.task.id);
    if (pending.stage !== stage) return remaining;
    const current = workspace.tasks.find(({ id }) => id === pending.task.id) ?? pending.task;
    const index = pending.before === undefined ? remaining.length : remaining.findIndex(({ id }) => id === pending.before);
    remaining.splice(index < 0 ? remaining.length : index, 0, { ...current, status: stage, claim: current.status === stage ? current.claim : null });
    return remaining;
  }

  const taskName = (id: string | number) => workspace.tasks.find((task) => task.id === id)?.title ?? 'Task';

  return (
    <DndContext sensors={sensors} collisionDetection={locateDrop}
      onDragStart={({ active }) => setDragged(workspace.tasks.find(({ id }) => id === active.id) ?? null)}
      onDragMove={updateHover} onDragOver={updateHover}
      onDragCancel={() => { setDragged(null); setHover(null); }} onDragEnd={finish}
      accessibility={{
        screenReaderInstructions: { draggable: 'Press Space to pick up, the arrow keys to move, and Space to drop. Press Escape to cancel.' },
        announcements: {
          onDragStart: ({ active }) => 'Picked up ' + taskName(active.id) + '.',
          onDragOver: ({ over }) => over?.data.current ? stageLabels[(over.data.current as DropTarget).stage] : undefined,
          onDragEnd: ({ active, over }) => {
            const task = workspace.tasks.find(({ id }) => id === active.id);
            const target = over?.data.current as DropTarget | undefined;
            if (!task || !target || target.card === task.id) return 'No move.';
            const { stage } = target;
            const problem = taskMoveProblem(workspace, task, stage);
            return problem?.message ?? task.title + ' dropped in ' + stageLabels[stage] + '.';
          },
          onDragCancel: () => 'Drag canceled.',
        },
      }}>
      <div className="board-columns" aria-label="Tasks by status" data-dragging={!!dragged}>
        {stages.map((stage) => <KanbanColumn key={stage} stage={stage} tasks={cardsIn(stage)}
          selected={selected} disabled={disabled} onSelect={onSelect} workspace={workspace}
          target={hover?.stage === stage ? hover : null} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <div className="task-card task-card-overlay" aria-hidden="true"><CardFace task={dragged} /></div>}
      </DragOverlay>
    </DndContext>
  );
}

function KanbanColumn({ stage, tasks, selected, disabled, target, workspace, onSelect }: {
  stage: TaskStage; tasks: Task[]; selected?: string; disabled: boolean; target: Placement | null;
  workspace: Workspace; onSelect: (id: string) => void;
}) {
  const { setNodeRef } = useDroppable({ id: 'column:' + stage, disabled, data: { stage } satisfies DropTarget });
  const Icon = stageIcons[stage];
  const problem = target && taskMoveProblem(workspace, target.task, stage);
  const blocked = !!problem && problem.code !== 'checks_required';
  return (
    <section ref={setNodeRef} className="board-column" data-stage={stage} data-over={!!target} data-blocked={blocked} aria-label={stageLabels[stage]}>
      <h2><Icon className="stage-dot" data-stage={stage} />{stageLabels[stage]}<span>{tasks.length}</span></h2>
      <SortableContext items={tasks.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <div className="kanban-stack" data-insert-end={!!target && !target.before}>
          {tasks.map((task) => <KanbanCard key={task.id} task={task} selected={selected === task.id}
            insert={target?.before === task.id} blocked={blockedBy(workspace, task).length > 0}
            disabled={disabled} onSelect={onSelect} />)}
        </div>
      </SortableContext>
    </section>
  );
}

function KanbanCard({ task, selected, insert, blocked, disabled, onSelect }: {
  task: Task; selected: boolean; insert: boolean; blocked: boolean; disabled: boolean; onSelect: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useSortable({
    id: task.id, disabled, data: { stage: task.status, card: task.id } satisfies DropTarget,
  });
  return (
    <Button {...attributes} {...listeners} id={'kanban-' + task.id} ref={setNodeRef}
      variant="outline" className="task-card" data-dragging={isDragging} data-insert={insert}
      aria-pressed={selected} onClick={() => onSelect(task.id)}>
      <CardFace task={task} blocked={blocked} />
    </Button>
  );
}

function CardFace({ task, blocked = false }: { task: Task; blocked?: boolean }) {
  return <>
    <GripVertical className="task-grip" aria-hidden="true" />
    <span className="task-card-copy"><strong>{task.title}</strong>
      <span className="task-card-meta"><i data-priority={task.priority} aria-hidden="true" />
        <span>{task.claim?.by ?? task.priority}</span>{blocked && <LockKeyhole aria-label="Waiting for dependencies" />}</span>
    </span>
  </>;
}
