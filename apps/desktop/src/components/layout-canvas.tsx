import { useCallback, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import {
  ArrowRight, BetweenHorizontalStart, Columns2, GripVertical, Grid2X2, Heading, Image, LayoutPanelTop, List, MousePointer2,
  PanelsTopLeft, RectangleEllipsis, Square, SquareCheck, Table2, TextCursorInput, Type,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { layoutNodes, type LayoutBlockInput, type LayoutDocument, type LayoutKind, type LayoutNode, type LayoutViewport } from '../../../../packages/core/src/layout.ts';

export const blockKinds = {
  container: { label: 'Section', icon: Square }, navbar: { label: 'Navigation', icon: LayoutPanelTop },
  sidebar: { label: 'Sidebar', icon: Columns2 }, heading: { label: 'Heading', icon: Heading },
  text: { label: 'Text', icon: Type }, button: { label: 'Button', icon: MousePointer2 },
  input: { label: 'Input', icon: TextCursorInput }, select: { label: 'Select', icon: RectangleEllipsis },
  checkbox: { label: 'Checkbox', icon: SquareCheck }, card: { label: 'Card', icon: PanelsTopLeft },
  list: { label: 'List', icon: List }, table: { label: 'Table', icon: Table2 },
  image: { label: 'Image', icon: Image }, divider: { label: 'Divider', icon: BetweenHorizontalStart },
} satisfies Record<LayoutKind, { label: string; icon: typeof Square }>;

export const nodeTitle = (node: LayoutNode) => node.label || (Object.hasOwn(blockKinds, node.type) ? blockKinds[node.type as LayoutKind].label : node.type);
const deviceWidths: Record<LayoutViewport, number> = { desktop: 1120, tablet: 834, mobile: 390 };
const paletteGroups = [
  ['Structure', ['container', 'row', 'grid', 'navbar', 'sidebar', 'divider']],
  ['Content', ['heading', 'text', 'card', 'list', 'table', 'image']],
  ['Controls', ['button', 'input', 'select', 'checkbox']],
] as const;

export type Placement = { parent: string; before?: string };
export type LayoutDragItem =
  | (LayoutBlockInput & { label: string })
  | { node: LayoutNode; label: string; parent?: string; next?: string };
type DropPoint = Placement & { side: 'before' | 'after' | 'inside'; node: string; depth: number; label: string };

export const layoutGripId = (id: string) => 'layout-grip-' + id;

export function LayoutDragContext({ children, base, disabled, onPlace }: {
  children: ReactNode; base: string; disabled: boolean;
  onPlace: (item: LayoutDragItem, place: Placement, base: string, keyboard: boolean) => void;
}) {
  const keyboardTarget = useRef<string | undefined>(undefined);
  const start = useRef<{ base: string; item: LayoutDragItem; subtree: Set<string> } | null>(null);
  const [item, setItem] = useState<LayoutDragItem | null>(null);

  function canPlace(point: DropPoint) {
    const drag = start.current;
    if (disabled || !drag) return false;
    if ('kind' in drag.item) return true;
    return !drag.subtree.has(point.node) && !drag.subtree.has(point.parent)
      && !(drag.item.parent === point.parent && (point.before === drag.item.next || point.before === drag.item.node.id));
  }

  const locate: CollisionDetection = (args) => {
    const { pointerCoordinates: pointer } = args;
    if (!pointer) return keyboardTarget.current ? [{ id: keyboardTarget.current }] : [];
    const hit = document.elementFromPoint(pointer.x, pointer.y);
    if (!hit?.closest('[data-layout-frame]')) return [];
    const block = hit.closest<HTMLElement>('[data-block]');
    // Reject the source subtree even where it has no drop point of its own.
    if (start.current?.subtree.has(block?.dataset.block ?? '')) return [];
    const hits = pointerWithin(args).sort((left, right) => {
      const a = left.data?.droppableContainer.data.current as DropPoint;
      const b = right.data?.droppableContainer.data.current as DropPoint;
      return b.depth - a.depth || Number(a.side === 'inside') - Number(b.side === 'inside');
    });
    // A component's body also targets its closest edge. A section's body accepts children.
    const picked = hits[0]?.data?.droppableContainer.data.current as DropPoint | undefined;
    if (block && block.dataset.type !== 'container' && picked?.side === 'inside') {
      const before = args.droppableRects.get(block.dataset.block + ':before');
      const after = args.droppableRects.get(block.dataset.block + ':after');
      if (before && after) {
        const distance = (rect: typeof before) => Math.hypot(pointer.x - rect.left - rect.width / 2, pointer.y - rect.top - rect.height / 2);
        const id = block.dataset.block + (distance(before) <= distance(after) ? ':before' : ':after');
        const destination = args.droppableContainers.find((entry) => entry.id === id);
        if (destination) return canPlace(destination.data.current as DropPoint) ? [{ id }] : [];
      }
    }
    return hits.slice(0, 1).filter((collision) => canPlace(collision.data?.droppableContainer.data.current as DropPoint));
  };

  const moveKeyboard: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const forwards = event.code === 'ArrowDown' || event.code === 'ArrowRight';
    if (!forwards && event.code !== 'ArrowUp' && event.code !== 'ArrowLeft') return;
    event.preventDefault();
    const visited = new Set<string>();
    const targets = context.droppableContainers.getEnabled()
      .filter((entry) => entry.node.current && canPlace(entry.data.current as DropPoint))
      .sort((a, b) => a.node.current!.compareDocumentPosition(b.node.current!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
      .filter((entry) => {
        const { parent, before } = entry.data.current as DropPoint;
        const key = parent + ':' + (before ?? '');
        if (visited.has(key)) return false;
        visited.add(key);
        return true;
      });
    const at = targets.findIndex(({ id }) => id === keyboardTarget.current);
    const target = targets[at < 0 ? (forwards ? 0 : targets.length - 1) : at + (forwards ? 1 : -1)];
    if (!target) return;
    const element = target.node.current!;
    keyboardTarget.current = String(target.id);
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const rect = element.getBoundingClientRect();
    // The target ID determines the drop. Coordinates only keep the overlay near it.
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    return { x, y: x === currentCoordinates.x && y === currentCoordinates.y ? y + 1 : y };
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 7 } }),
    useSensor(KeyboardSensor, { coordinateGetter: moveKeyboard, keyboardCodes: { start: ['Space'], end: ['Space', 'Enter'], cancel: ['Escape'] } }),
  );

  function clearDrag() {
    keyboardTarget.current = undefined;
    start.current = null;
    setItem(null);
  }

  return <DndContext sensors={sensors} collisionDetection={locate}
    onDragStart={({ active }) => {
      const source = active.data.current as LayoutDragItem;
      start.current = { base, item: source, subtree: new Set('node' in source ? [...layoutNodes(source.node)].map(({ id }) => id) : []) };
      setItem(source);
    }}
    onDragCancel={clearDrag}
    onDragEnd={({ over, activatorEvent }) => {
      const drag = start.current;
      const point = over?.data.current as DropPoint | undefined;
      if (drag && point && canPlace(point)) onPlace(drag.item, { parent: point.parent, before: point.before }, drag.base, activatorEvent instanceof KeyboardEvent);
      clearDrag();
    }}
    accessibility={{
      screenReaderInstructions: { draggable: 'Press Space to pick up. Use the arrow keys to choose an insertion point. Press Space to drop or Escape to cancel.' },
      announcements: {
        onDragStart: ({ active }) => 'Picked up ' + (active.data.current as LayoutDragItem).label + '.',
        onDragOver: ({ over }) => (over?.data.current as DropPoint | undefined)?.label ?? 'No insertion point.',
        onDragEnd: ({ over }) => over ? 'Placement selected.' : 'No change.',
        onDragCancel: () => 'Drag canceled.',
      },
    }}>
    <div className="layout-drag-surface" data-dragging={!!item}>{children}</div>
    <DragOverlay dropAnimation={null} style={{ pointerEvents: 'none' }}>
      {item && <div className="layout-drag-label" aria-hidden="true"><GripVertical />{item.label}</div>}
    </DragOverlay>
  </DndContext>;
}

export function BlockPalette({ disabled, onAdd }: { disabled: boolean; onAdd: (block: LayoutBlockInput) => void }) {
  return <aside className="layout-palette" aria-label="Block palette">
    <header><h2>Blocks</h2><p>Drag onto the canvas or click to add.</p></header>
    <div className="layout-palette-groups">{paletteGroups.map(([label, kinds]) =>
      <section className="layout-palette-group" key={label}>
        <h3>{label}</h3><div>{kinds.map((kind) => <PaletteBlock key={kind} kind={kind} disabled={disabled} onAdd={onAdd} />)}</div>
      </section>)}</div>
  </aside>;
}

function PaletteBlock({ kind, disabled, onAdd }: { kind: LayoutKind | 'row' | 'grid'; disabled: boolean; onAdd: (block: LayoutBlockInput) => void }) {
  const preset = kind === 'row' || kind === 'grid';
  const block: LayoutBlockInput = preset ? { kind: 'container', direction: kind } : { kind };
  const { label, icon: Icon } = preset ? (kind === 'row' ? { label: 'Row', icon: Columns2 } : { label: 'Grid', icon: Grid2X2 }) : blockKinds[kind];
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: 'palette:' + kind, disabled, data: { ...block, label } satisfies LayoutDragItem,
  });
  const setRef = useCallback((element: HTMLButtonElement | null) => {
    setNodeRef(element);
    setActivatorNodeRef(element);
  }, [setNodeRef, setActivatorNodeRef]);
  return <Button {...attributes} {...listeners} ref={setRef}
    variant="ghost" size="sm" className="layout-palette-block" data-picked-up={isDragging} disabled={disabled}
    aria-label={'Add ' + label} onClick={() => onAdd(block)}><Icon /><span>{label}</span><GripVertical className="palette-grip" /></Button>;
}

type WireframeEdit = {
  selected: string; select: (id: string) => void; disabled: boolean;
  resize: (id: string, axis: 'width' | 'height', size: number, base: string) => void;
};
type WireframeProps = {
  layout: LayoutDocument; device: LayoutViewport; state: string; edit?: WireframeEdit; navigate?: (id: string) => void;
};
type WireNodeProps = Omit<WireframeProps, 'layout'> & {
  node: LayoutNode; base: string; depth: number; parent?: LayoutNode; parentDirection?: string; next?: string;
};

export function Wireframe({ layout, device, state, edit, navigate }: WireframeProps) {
  const size = layout.model.viewports?.[device]?.split('x', 1)[0];
  return <div className="wireframe" data-device={device} data-layout-frame={edit ? '' : undefined} style={{ maxWidth: size ? Number(size) : deviceWidths[device] }}>
    <WireNode node={layout.model.root} base={layout.hash} depth={0} {...{ device, state, edit, navigate }} />
  </div>;
}

function WireNode({ node, base, depth, parent, parentDirection, next, device, state, edit, navigate }: WireNodeProps) {
  const settings = { ...node, ...node.responsive?.[device] };
  if (settings.hidden) return null;
  const direction = device === 'mobile' && !node.responsive?.mobile?.direction && settings.direction === 'row' ? 'column' : settings.direction;
  const columns = node.responsive?.[device]?.columns ?? (device === 'mobile' ? 1 : device === 'tablet' ? Math.min(settings.columns ?? 2, 2) : settings.columns ?? 3);
  const style: CSSProperties = { width: device === 'mobile' && typeof settings.width !== 'number' ? undefined : settings.width,
    height: settings.height, flexGrow: settings.grow, gap: settings.gap, padding: settings.padding,
    ...(direction === 'grid' ? { display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : direction ? { display: 'flex', flexDirection: direction } : {}) };
  const label = nodeTitle(node);
  const children = node.children ?? [];
  const container = node.type === 'container';
  const action = !edit && node.navigate && navigate ? <Button size="sm" disabled={state === 'disabled' && !!node.states?.includes('disabled')}
    type="button" onClick={() => navigate(node.navigate!)}>{label}<ArrowRight /></Button> : <span className="wire-button">{label}</span>;
  let face: ReactNode;
  if (node.states?.includes(state) && state !== 'default' && state !== 'disabled') face = <div className="wire-state">{state === 'empty' ? 'Nothing here yet' : state === 'loading' ? 'Loading…' : 'Could not load'}</div>;
  else if (container || children.length) face = children.map((child, index) => <WireNode key={child.id} node={child} parent={node}
    next={children[index + 1]?.id} depth={depth + 1} parentDirection={direction === 'grid' && columns === 1 ? 'column' : direction} {...{ base, device, state, edit, navigate }} />);
  else if (node.type === 'button') face = action;
  else if (node.type === 'heading') face = <strong className="wire-heading">{label}</strong>;
  else if (node.type === 'input' || node.type === 'select') face = <label className="wire-input"><span>{label}</span><Input tabIndex={-1} readOnly placeholder={node.placeholder ?? (node.type === 'select' ? 'Select…' : '')} /></label>;
  else if (node.type === 'checkbox') face = <span className="wire-check"><i />{label}</span>;
  else if (node.type === 'divider') face = <hr />;
  else if (['card', 'table', 'list', 'image'].includes(node.type)) face = <div className="wire-structured"><strong>{label}</strong>{(node.type === 'list' || node.type === 'table') && <span><i /><i /><i /></span>}</div>;
  else face = <span>{label}</span>;
  if (node.repeat && node.repeat.count > 1 && !children.length) face = <div className="wire-repeat" data-grid={node.repeat.mode === 'grid'}>
    {Array.from({ length: node.repeat.count }, (_, index) => <span key={index}>{face}</span>)}
  </div>;
  const empty = children.every((child) => (child.responsive?.[device]?.hidden ?? child.hidden));
  if (edit) return <EditableNode {...{ node, base, depth, parent, parentDirection, next, device, edit, style, label, empty }}>{face}</EditableNode>;
  return <div className={parent ? 'wire-block' : 'wire-root'} style={style} data-type={node.type} data-block={node.id}>{face}</div>;
}

function DropZone({ point, axis, disabled }: { point: DropPoint; axis?: 'x' | 'y'; disabled: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: point.node + ':' + point.side, data: point, disabled });
  return <span ref={setNodeRef} className="wire-drop-zone" aria-hidden="true" data-drop-side={point.side} data-drop-axis={axis} data-over={isOver} />;
}

type ResizeGesture = { axis: 'width' | 'height'; base: string; origin: number; initial: number; maximum: number };

function EditableNode({ node, base, depth, parent, parentDirection, next, device, edit, style, label, empty, children }:
  Omit<WireNodeProps, 'state' | 'edit'> & { edit: WireframeEdit; style: CSSProperties; label: string; empty: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<ResizeGesture | null>(null);
  const [sizing, setSizing] = useState<{ axis: 'width' | 'height'; value: number; lockedWidth: boolean } | null>(null);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: 'block:' + node.id, disabled: !parent || edit.disabled,
    data: { node, label, parent: parent?.id, next } satisfies LayoutDragItem,
  });
  const setRef = useCallback((element: HTMLDivElement | null) => {
    ref.current = element;
    setNodeRef(element);
  }, [setNodeRef]);
  const selected = edit.selected === node.id;
  const canResize = parent && selected && device === 'desktop' && !edit.disabled;
  const name = parent ? label : 'Screen';
  const point = { node: node.id, depth };
  const axis = parentDirection === 'row' || parentDirection === 'grid' ? 'x' : 'y';

  function startResize(event: PointerEvent<HTMLButtonElement>, axis: ResizeGesture['axis']) {
    if (event.button !== 0 || !ref.current?.parentElement) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = ref.current.getBoundingClientRect();
    const parent = ref.current.parentElement;
    const parentStyle = getComputedStyle(parent);
    const innerWidth = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight);
    // The renderer uses equal grid tracks, so each component is bounded by a single track.
    const trackWidth = parentStyle.display === 'grid' ? parseFloat(parentStyle.gridTemplateColumns) : innerWidth;
    gesture.current = { axis, base, origin: axis === 'width' ? event.clientX : event.clientY, initial: bounds[axis],
      maximum: axis === 'width' ? Math.min(10_000, Math.max(trackWidth || innerWidth, bounds.width)) : 10_000 };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function measuredSize(event: PointerEvent<HTMLButtonElement>, g: ResizeGesture) {
    const coordinate = g.axis === 'width' ? event.clientX : event.clientY;
    return Math.round(Math.min(g.maximum, Math.max(16, g.initial + coordinate - g.origin)));
  }

  function endResize(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    gesture.current = null;
    setSizing(null);
    if (!g || edit.disabled) return;
    const value = measuredSize(event, g);
    if (Math.abs(value - g.initial) >= 1) edit.resize(node.id, g.axis, value, g.base);
  }

  return <div ref={setRef} className={parent ? 'wire-block' : 'wire-root'}
    style={sizing ? { ...style, [sizing.axis]: sizing.value, ...(sizing.lockedWidth ? { flexGrow: 0 } : {}) } : style}
    data-type={node.type} data-block={node.id} data-selected={selected} data-editing="true" data-picked-up={isDragging}
    onMouseDown={parent && !edit.disabled ? (event) => {
      const hit = event.target as HTMLElement;
      if (hit.closest('[data-block]') === event.currentTarget && !hit.closest('button, input, textarea')) listeners?.onMouseDown?.(event);
    } : undefined}
    onClick={(event) => { event.stopPropagation(); edit.select(node.id); }}>
    {parent?.type === 'container' && <DropZone disabled={edit.disabled} axis={axis}
      point={{ ...point, parent: parent.id, before: node.id, side: 'before', label: 'Before ' + name }} />}
    {children}
    {node.type === 'container' && <>
      {empty && <div className="wire-empty-section"><strong>{parent ? label : 'Start with a block'}</strong><span>Drop a block here</span></div>}
      <DropZone disabled={edit.disabled} point={{ ...point, parent: node.id, side: 'inside', label: 'Inside ' + name }} />
    </>}
    {parent?.type === 'container' && <DropZone disabled={edit.disabled} axis={axis}
      point={{ ...point, parent: parent.id, before: next, side: 'after', label: 'After ' + name }} />}
    {parent && <Button {...attributes} {...listeners} ref={setActivatorNodeRef} id={layoutGripId(node.id)} type="button"
      variant="outline" size="icon-xs" className="wire-grip" aria-label={'Move ' + label} aria-pressed={selected} disabled={edit.disabled}
      title={'Drag ' + label} onClick={(event) => { event.stopPropagation(); edit.select(node.id); }}><GripVertical /></Button>}
    {canResize && (['width', 'height'] as const).filter((axis) => node.responsive?.desktop?.[axis] === undefined
      && (axis !== 'width' || !node.responsive?.desktop?.grow)).map((axis) =>
      <Button key={axis} type="button" variant="outline" size="icon-xs" tabIndex={-1}
        className="wire-resize" data-axis={axis} title={'Drag to resize ' + axis} aria-label={'Resize ' + label + ' ' + axis}
        onPointerDown={(event) => startResize(event, axis)}
        onPointerMove={(event) => {
          const g = gesture.current;
          if (g) setSizing({ axis: g.axis, value: measuredSize(event, g), lockedWidth: g.axis === 'width' });
        }}
        onPointerUp={endResize} onLostPointerCapture={() => { gesture.current = null; setSizing(null); }} />)}
    {sizing && <span className="wire-size-readout">{sizing.value} px</span>}
  </div>;
}
