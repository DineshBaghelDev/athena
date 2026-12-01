import { useState } from 'react';
import {
  closestCorners, DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, TouchSensor,
  useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { Circle, GripVertical } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { stageTasks } from '../../../../packages/core/src/workflow.ts';
import { stageLabels, stages, type Task, type TaskStage, type Workspace } from '../../../../packages/core/src/workspace.ts';

type DropTarget = { stage: TaskStage; card?: string };
type MoveCard = (task: Task, stage: TaskStage, before: string | undefined, keyboard: boolean) => Promise<void>;
type Reorder = { id: string; stage: TaskStage; before?: string };

const locateDrop: CollisionDetection = (args) => {
  if (!args.pointerCoordinates) return closestCorners(args);
  const hits = pointerWithin(args);
  const cards = hits.filter(({ id }) => !String(id).startsWith('column:'));
  return cards.length ? cards : hits;
};

export function Kanban({ workspace, selected, disabled, onSelect, onMove }: {
  workspace: Workspace; selected?: string; disabled: boolean;
  onSelect: (task: string) => void; onMove: MoveCard;
}) {
  const [dragged, setDragged] = useState<Task | null>(null);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter', 'Tab'] },
    }),
  );

  function finish(event: DragEndEvent) {
    const task = dragged;
    setDragged(null);
    const target = event.over?.data.current as DropTarget | undefined;
    if (!task || disabled || !target || target.card === task.id) return;
    const keyboard = event.activatorEvent instanceof KeyboardEvent;
    let before: string | undefined;

    if (target.card && event.over) {
      const column = stageTasks(workspace, target.stage);
      const cards = column.filter(({ id }) => id !== task.id);
      const index = cards.findIndex(({ id }) => id === target.card);
      if (index < 0) return;
      const bounds = event.active.rect.current.translated;
      const after = keyboard ? task.status === target.stage && column.findIndex(({ id }) => id === task.id) < column.findIndex(({ id }) => id === target.card) :
        bounds && bounds.top + bounds.height / 2 > event.over.rect.top + event.over.rect.height / 2;
      before = cards[index + (after ? 1 : 0)]?.id;
    }

    if (task.status === target.stage) setReorder({ id: task.id, stage: target.stage, before });
    void onMove(task, target.stage, before, keyboard).finally(() => setReorder(null));
  }

  function cardsIn(stage: TaskStage) {
    const cards = stageTasks(workspace, stage);
    if (reorder?.stage !== stage) return cards;
    const task = cards.find(({ id }) => id === reorder.id);
    if (!task) return cards;
    const remaining = cards.filter(({ id }) => id !== reorder.id);
    const index = reorder.before === undefined ? remaining.length : remaining.findIndex(({ id }) => id === reorder.before);
    if (index < 0) return cards;
    remaining.splice(index, 0, task);
    return remaining;
  }

  const taskName = (id: string | number) => workspace.tasks.find((task) => task.id === id)?.title ?? 'Task';

  return (
    <DndContext sensors={sensors} collisionDetection={locateDrop}
      onDragStart={({ active }) => setDragged(workspace.tasks.find(({ id }) => id === active.id) ?? null)}
      onDragCancel={() => setDragged(null)} onDragEnd={finish}
      accessibility={{
        screenReaderInstructions: { draggable: 'Press Space to pick up, the arrow keys to move, and Space to drop. Press Escape to cancel.' },
        announcements: {
          onDragStart: ({ active }) => 'Picked up ' + taskName(active.id) + '.',
          onDragOver: ({ over }) => over?.data.current ? stageLabels[(over.data.current as DropTarget).stage] : undefined,
          onDragEnd: ({ active, over }) => over?.data.current ? taskName(active.id) + ' dropped in ' + stageLabels[(over.data.current as DropTarget).stage] + '.' : 'No drop target.',
          onDragCancel: () => 'Drag canceled.',
        },
      }}>
      <div className="board-columns" aria-label="Tasks by status">
        {stages.map((stage) => <KanbanColumn key={stage} stage={stage} tasks={cardsIn(stage)}
          selected={selected} disabled={disabled} dragging={!!dragged} onSelect={onSelect} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <div className="task-card task-card-overlay" aria-hidden="true"><CardFace task={dragged} /></div>}
      </DragOverlay>
    </DndContext>
  );
}

function KanbanColumn({ stage, tasks, selected, disabled, dragging, onSelect }: {
  stage: TaskStage; tasks: Task[]; selected?: string; disabled: boolean; dragging: boolean; onSelect: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'column:' + stage, disabled, data: { stage } satisfies DropTarget });
  return (
    <section ref={setNodeRef} className="board-column" data-stage={stage} data-over={isOver} aria-label={stageLabels[stage]}>
      <h2><Circle className="stage-dot" data-stage={stage} />{stageLabels[stage]}<span>{tasks.length}</span></h2>
      <SortableContext items={tasks.map(({ id }) => id)} strategy={verticalListSortingStrategy}>
        <div className="kanban-stack">
          {tasks.map((task) => <KanbanCard key={task.id} task={task} selected={selected === task.id} disabled={disabled} onSelect={onSelect} />)}
          {!tasks.length && <div className="board-drop-space" data-dragging={dragging}>{dragging ? 'Drop here' : 'No tasks'}</div>}
        </div>
      </SortableContext>
    </section>
  );
}

function KanbanCard({ task, selected, disabled, onSelect }: {
  task: Task; selected: boolean; disabled: boolean; onSelect: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging, isOver } = useSortable({
    id: task.id, disabled, data: { stage: task.status, card: task.id } satisfies DropTarget,
  });
  return (
    <Button {...attributes} {...listeners} id={'kanban-' + task.id} ref={setNodeRef}
      variant="outline" className="task-card" data-dragging={isDragging} data-over={isOver}
      aria-pressed={selected} onClick={() => onSelect(task.id)}>
      <CardFace task={task} />
    </Button>
  );
}

function CardFace({ task }: { task: Task }) {
  return <>
    <GripVertical className="task-grip" aria-hidden="true" />
    <span className="task-card-copy"><strong>{task.title}</strong>
      <span>{task.priority} priority{task.claim && ' · ' + task.claim.by}</span>
    </span>
  </>;
}
