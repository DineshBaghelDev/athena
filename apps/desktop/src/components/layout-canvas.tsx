import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import {
  BetweenHorizontalStart, Columns2, GripVertical, Grid2X2, Heading, Image, LayoutPanelTop, List, MousePointer2,
  PanelsTopLeft, Plus, RectangleEllipsis, Square, SquareCheck, Table2, TextCursorInput, Type,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { layoutArrangement, layoutCanContain, layoutKinds, layoutNodes, layoutSides, type LayoutBlockInput, type LayoutDocument, type LayoutKind, type LayoutNode, type LayoutSide, type LayoutViewport } from '../../../../packages/core/src/layout.ts';
import { WireBlockFace, WireNavigationChrome } from './wire-block-face';
import { sidebarMinWidth, wireGridTracks, wireResizeWidthLimit, wireRowSizing, wireWidth, type WireDimensions, type WireResizeDraft } from './wire-sizing';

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
    if (block && block.dataset.container !== 'true' && picked?.side === 'inside') {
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
  const [category, setCategory] = useState<string>(paletteGroups[0][0]);
  return <aside className="layout-palette" aria-label="Block palette">
    <header><h2>Blocks</h2><p>Drag onto the canvas or click to add.</p>
      <ToggleGroup type="single" size="sm" variant="outline" className="layout-palette-tabs" aria-label="Block category"
        value={category} onValueChange={(value) => { if (value) setCategory(value); }}>
        {paletteGroups.map(([label]) => <ToggleGroupItem key={label} value={label}>{label}</ToggleGroupItem>)}
      </ToggleGroup>
    </header>
    <div className="layout-palette-groups">{paletteGroups.map(([label, kinds]) =>
      <section className="layout-palette-group" data-active={category === label} key={label}>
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
  resize: (id: string, dimensions: WireDimensions, base: string) => void;
  addBeside: (id: string, side: LayoutSide, block: LayoutBlockInput, base: string) => void;
};
type WireframeProps = {
  layout: LayoutDocument; device: LayoutViewport; state: string; edit?: WireframeEdit; interactive?: boolean; navigate?: (id: string) => void;
  screenIds?: ReadonlySet<string>;
};
type WireNodeProps = Omit<WireframeProps, 'layout'> & {
  node: LayoutNode; base: string; depth: number; parent?: LayoutNode; parentDirection?: string; next?: string;
  sizing?: WireResizeDraft; setSizing: (draft?: WireResizeDraft) => void;
};

export function Wireframe({ layout, device, state, edit, navigate, interactive, screenIds }: WireframeProps) {
  const size = layout.model.viewports?.[device]?.split('x', 1)[0];
  const [sizing, setSizing] = useState<WireResizeDraft>();
  return <div className="wireframe" data-device={device} data-layout-frame={edit ? '' : undefined} style={{ maxWidth: size ? Number(size) : deviceWidths[device] }}>
    <WireNode node={layout.model.root} base={layout.hash} depth={0} {...{ device, state, edit, navigate, interactive, screenIds, sizing, setSizing }} />
  </div>;
}

function WireNode({ node, base, depth, parent, parentDirection, next, device, state, edit, navigate, interactive, screenIds, sizing, setSizing }: WireNodeProps) {
  const settings = { ...node, ...node.responsive?.[device] };
  if (settings.hidden) return null;
  const nav = node.type === 'sidebar' || node.type === 'navbar' ? node.type : undefined;
  const container = layoutCanContain(node);
  const children = node.children ?? [];
  const visible = children.filter((child) => !(child.responsive?.[device]?.hidden ?? child.hidden));
  const direction = layoutArrangement(node, device);
  const maxColumns = node.responsive?.[device]?.columns ?? (device === 'mobile' ? 1 : device === 'tablet' ? Math.min(settings.columns ?? 2, 2) : settings.columns ?? 3);
  const columns = Math.min(maxColumns, Math.max(1, visible.length));
  const gap = settings.gap ?? (nav ? 8 : 0);
  const grid = direction === 'grid' ? wireGridTracks(visible, columns, gap, device, sizing) : undefined;
  const parentArrangement = parent && layoutArrangement(parent, device);
  const horizontalAlignment = parentArrangement !== 'row';
  const inheritedAlignment = parent?.responsive?.[device]?.align ?? parent?.align;
  const stretch = (settings.alignSelf ?? inheritedAlignment) === 'stretch' && horizontalAlignment;
  const width = wireWidth(node, device, sizing) ?? (stretch ? '100%' : undefined);
  const current = sizing?.id === node.id ? sizing : undefined;
  const grow = current?.width === undefined ? settings.grow : 0;
  const height = current?.height ?? settings.height;
  const style: CSSProperties = { width, height, flexGrow: grow, gap,
    ...(settings.padding !== undefined ? { paddingBlock: settings.padding, paddingInline: `min(${settings.padding}px, 25%)` } : {}),
    ...(grid ? { display: 'grid', gridTemplateColumns: grid.template } :
      direction === 'row' || direction === 'column' ? { display: 'flex', flexDirection: direction } : {}),
    ...(direction === 'row' && visible.some((child) => child.type === 'sidebar') ? { flexWrap: 'wrap' } : {}),
    ...(parent && parentDirection === 'row' ? wireRowSizing(node, parent, width, grow) : {}),
    justifyContent: settings.justify, alignItems: grid ? undefined : settings.align, justifyItems: grid ? settings.align : undefined,
    alignSelf: parentArrangement === 'grid' ? settings.alignY : parentArrangement === 'row' ? settings.alignY ?? settings.alignSelf : settings.alignSelf,
    justifySelf: parentArrangement === 'grid' ? settings.alignSelf : undefined,
    ...(parentArrangement === 'column' && settings.alignY ? {
      marginBlockStart: settings.alignY === 'start' ? undefined : 'auto',
      marginBlockEnd: settings.alignY === 'end' ? undefined : 'auto',
    } : {}) };
  const label = nodeTitle(node);
  const blockFace = <WireBlockFace {...{ node, label, state }} interactive={!!interactive}
    navigate={node.navigate && screenIds?.has(node.navigate) ? navigate : undefined} />;
  const renderState = state !== 'default' && state !== 'disabled' && node.states?.includes(state);
  let face: ReactNode = blockFace;
  if (!renderState && (container || children.length)) face = <>
    {nav && <WireNavigationChrome kind={nav} label={label} empty={!visible.length} />}
    {children.map((child, index) => <WireNode key={child.id} node={child} parent={node}
      next={children[index + 1]?.id} depth={depth + 1}
      parentDirection={direction === 'grid' && columns === 1 ? 'column' : direction}
      {...{ base, device, state, edit, navigate, interactive, screenIds, sizing, setSizing }} />)}
  </>;
  else if (!renderState && node.repeat && node.repeat.count > 1) face = <div className="wire-repeat" data-grid={node.repeat.mode === 'grid'}>
    {Array.from({ length: node.repeat.count }, (_, index) => <div key={index}>{blockFace}</div>)}
  </div>;
  const frame = { className: parent ? 'wire-block' : 'wire-root', style, 'data-type': node.type, 'data-block': node.id,
    'data-container': container, 'data-sized-height': height !== undefined && height !== 'auto', 'data-grid-minimums': grid?.minimums.join(',') };
  if (edit) return <EditableNode {...{ node, base, depth, parent, parentDirection, next, edit, frame, label, setSizing }}
    current={current} empty={!visible.length}>{face}</EditableNode>;
  return <div {...frame}>{face}</div>;
}

function DropZone({ point, axis, disabled }: { point: DropPoint; axis?: 'x' | 'y'; disabled: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: point.node + ':' + point.side, data: point, disabled });
  return <span ref={setNodeRef} className="wire-drop-zone" aria-hidden="true" data-drop-side={point.side} data-drop-axis={axis} data-over={isOver} />;
}

function AddBeside({ side, label, add }: { side: LayoutSide; label: string; add: (block: LayoutBlockInput) => void }) {
  const description = side === 'top' ? 'Add above ' + label : side === 'bottom' ? 'Add below ' + label : 'Add to ' + side + ' of ' + label;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="icon-xs" className="wire-add"
      data-side={side} aria-label={description} title={description} onClick={(event) => event.stopPropagation()}><Plus /></Button></DropdownMenuTrigger>
    <DropdownMenuContent aria-label={description} side={side} className="layout-side-menu" collisionPadding={12}>
      <DropdownMenuItem onSelect={() => add({ kind: 'container', direction: 'row' })}><Columns2 />Row</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => add({ kind: 'container', direction: 'grid' })}><Grid2X2 />Grid</DropdownMenuItem>
      {layoutKinds.map((kind) => {
        const Icon = blockKinds[kind].icon;
        return <DropdownMenuItem key={kind} onSelect={() => add({ kind })}><Icon />{blockKinds[kind].label}</DropdownMenuItem>;
      })}
    </DropdownMenuContent>
  </DropdownMenu>;
}

const resizeHandles = [
  { side: 'left', x: -1, y: 0 }, { side: 'right', x: 1, y: 0 }, { side: 'top', x: 0, y: -1 }, { side: 'bottom', x: 0, y: 1 },
  { side: 'top left', x: -1, y: -1 }, { side: 'top right', x: 1, y: -1 },
  { side: 'bottom left', x: -1, y: 1 }, { side: 'bottom right', x: 1, y: 1 },
] as const;
type ResizeGesture = {
  handle: (typeof resizeHandles)[number]; pointerId: number; base: string;
  x: number; y: number; width: number; height: number; widthScale: number; limit: number;
};

function EditableNode({ node, base, depth, parent, parentDirection, next, edit, frame, label, empty, current, setSizing, children }:
  Pick<WireNodeProps, 'node' | 'base' | 'depth' | 'parent' | 'parentDirection' | 'next' | 'setSizing'> & {
    edit: WireframeEdit; frame: { className: string; style: CSSProperties }; label: string; empty: boolean; current?: WireDimensions; children: ReactNode;
  }) {
  const ref = useRef<HTMLDivElement>(null);
  const gesture = useRef<ResizeGesture | null>(null);
  const readout = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!readout.current || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    readout.current.textContent = [current?.width === undefined ? undefined : Math.round(width),
      current?.height === undefined ? undefined : Math.round(height)].filter((value) => value !== undefined).join(' × ') + ' px';
  }, [current]);
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({
    id: 'block:' + node.id, disabled: !parent || edit.disabled,
    data: { node, label, parent: parent?.id, next } satisfies LayoutDragItem,
  });
  const setRef = useCallback((element: HTMLDivElement | null) => {
    ref.current = element;
    setNodeRef(element);
  }, [setNodeRef]);
  const selected = edit.selected === node.id;
  const canResize = parent && selected && !edit.disabled;
  const name = parent ? label : 'Screen';
  const point = { node: node.id, depth };
  const axis = parentDirection === 'row' || parentDirection === 'grid' ? 'x' : 'y';

  function startResize(event: PointerEvent<HTMLButtonElement>, handle: ResizeGesture['handle']) {
    if (event.button !== 0 || !event.isPrimary || !ref.current?.parentElement) return;
    event.preventDefault();
    event.stopPropagation();
    const { width, height } = ref.current.getBoundingClientRect();
    const inlineWidth = ref.current.style.width;
    // Keep a constrained preferred width moving in the same direction as its rendered width.
    const widthScale = width && inlineWidth.endsWith('px') ? Math.max(1, parseFloat(inlineWidth) / width) : 1;
    gesture.current = { handle, pointerId: event.pointerId, base, x: event.clientX, y: event.clientY, width, height,
      widthScale, limit: wireResizeWidthLimit(ref.current, width) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function measurements(event: PointerEvent<HTMLButtonElement>, g: ResizeGesture): WireDimensions {
    function dimension(initial: number, delta: number, limit: number, minimum = 16) {
      if (Math.abs(delta) < 2) return;
      const value = Math.round(Math.min(limit, Math.max(Math.min(minimum, initial), initial + delta)));
      if (value !== Math.round(initial)) return value;
    }
    const width = dimension(g.width, (event.clientX - g.x) * g.handle.x, g.limit, node.type === 'sidebar' ? sidebarMinWidth : 16);
    return { width: width === undefined ? undefined : Math.min(10_000, Math.round(width * g.widthScale)),
      height: dimension(g.height, (event.clientY - g.y) * g.handle.y, 10_000) };
  }

  function cancelResize(event: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.pointerId !== event.pointerId) return;
    gesture.current = null;
    setSizing();
  }

  function endResize(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || event.pointerId !== g.pointerId) return;
    cancelResize(event);
    if (edit.disabled) return;
    const dimensions = measurements(event, g);
    if (dimensions.width !== undefined || dimensions.height !== undefined) edit.resize(node.id, dimensions, g.base);
  }

  return <div ref={setRef} {...frame}
    data-selected={selected} data-editing="true" data-picked-up={isDragging}
    onMouseDown={parent && !edit.disabled ? (event) => {
      const hit = event.target as HTMLElement;
      if (hit.closest('[data-block]') === event.currentTarget && !hit.closest('button, input, textarea')) listeners?.onMouseDown?.(event);
    } : undefined}
    onClick={(event) => { event.stopPropagation(); edit.select(node.id); }}>
    {parent && layoutCanContain(parent) && <DropZone disabled={edit.disabled} axis={axis}
      point={{ ...point, parent: parent.id, before: node.id, side: 'before', label: 'Before ' + name }} />}
    {children}
    {layoutCanContain(node) && <>
      {empty && <div className="wire-empty-section">{node.type === 'container' && <strong>{parent ? label : 'Start with a block'}</strong>}<span>Drop a block here</span></div>}
      <DropZone disabled={edit.disabled} point={{ ...point, parent: node.id, side: 'inside', label: 'Inside ' + name }} />
    </>}
    {parent && layoutCanContain(parent) && <DropZone disabled={edit.disabled} axis={axis}
      point={{ ...point, parent: parent.id, before: next, side: 'after', label: 'After ' + name }} />}
    {parent && <Button {...attributes} {...listeners} ref={setActivatorNodeRef} id={layoutGripId(node.id)} type="button"
      variant="outline" size="icon-xs" className="wire-grip" aria-label={'Move ' + label} aria-pressed={selected} disabled={edit.disabled}
      title={'Drag ' + label} onClick={(event) => { event.stopPropagation(); edit.select(node.id); }}><GripVertical /></Button>}
    {canResize && parent && layoutCanContain(parent) && layoutSides.map((side) =>
      <AddBeside key={side} side={side} label={label} add={(block) => edit.addBeside(node.id, side, block, base)} />)}
    {canResize && resizeHandles.map((handle) =>
      <Button key={handle.side} type="button" variant="outline" size="icon-xs" tabIndex={-1}
        className="wire-resize" data-side={handle.side.replace(' ', '-')} title={'Resize from ' + handle.side}
        aria-label={'Resize ' + label + ' from ' + handle.side} onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => startResize(event, handle)}
        onPointerMove={(event) => {
          const g = gesture.current;
          if (g?.pointerId === event.pointerId) setSizing({ id: node.id, ...measurements(event, g) });
        }}
        onPointerUp={endResize} onPointerCancel={cancelResize} onLostPointerCapture={cancelResize} />)}
    {current && (current.width !== undefined || current.height !== undefined) && <span ref={readout} className="wire-size-readout" />}
  </div>;
}
