import { Fragment, memo, useCallback, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import {
  Background, BackgroundVariant, BaseEdge, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, ViewportPortal,
  useReactFlow, useStore, type Edge, type EdgeProps, type Node, type NodeProps,
} from '@xyflow/react';
import { Check, ChevronDown, Columns3, Database, Diamond, Layers2, Maximize, Minus, Monitor, Pencil, Plus, Radio, Redo2, Settings, StickyNote, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { diagramDiff, diagramNodeKinds, nodeSides, type Diagram, type DiagramNode, type NodeSide } from '../../../../packages/core/src/workspace.ts';
import { diagramBox, diagramPort, diagramRanks, nearestBoxPosition, routeDiagramWire, type Point } from '../../../../packages/core/src/diagram-layout.ts';
import { connectorProblem, type Action } from '../../../../packages/core/src/workflow.ts';

const { width: nodeWidth, height: nodeHeight, gapX, gapY } = diagramBox;
const ports: Record<NodeSide, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };
const offsets: Record<NodeSide, Point> = {
  left: { x: -270, y: 0 }, right: { x: 270, y: 0 },
  top: { x: 0, y: -145 }, bottom: { x: 0, y: 145 },
};
const opposite: Record<NodeSide, NodeSide> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

function wirePath(start: Point, end: Point, side: NodeSide, targetSide?: NodeSide) {
  const distance = Math.max(36, Math.hypot(end.x - start.x, end.y - start.y) * .42);
  const control = (point: Point, face: NodeSide) => `${point.x + Math.sign(offsets[face].x) * distance} ${point.y + Math.sign(offsets[face].y) * distance}`;
  return `M ${start.x} ${start.y} C ${control(start, side)} ${control(end, targetSide ?? opposite[side])} ${end.x} ${end.y}`;
}

type NodeUpdate = Omit<Extract<Action, {type: 'edit-node'}>, 'type' | 'target'>;
type NodeMove = Omit<Extract<Action, {type: 'move-node'}>, 'type' | 'target'>;
type ConnectorChange = Extract<Action, { type: 'edit-connector' }>['change'];
type Connection = NonNullable<NodeUpdate['connection']>;
type Draft = { base: string; location: Point; label: string; node?: string; connection?: Connection; kind: string };
type WireTarget = { id: string; side: NodeSide; location: Point; issue: string | null };
type Wire = Connection & { base: string; end: Point; target?: WireTarget; keyboard?: boolean };
type Pull = Connection & { base: string; pointer: number; start: Point; moved: boolean; screen: Point };
type EdgeLabelDraft = { id: string; base: string; label: string };
type ConnectorEvent = PointerEvent<HTMLButtonElement>;
type LabelEditor = { initial: string; kinds: readonly string[]; saving: boolean; setKind: (kind: string) => void;
  change: (text: string) => void; save: () => void; cancel: () => void };
type GraphNode = Node<DiagramNode & {
  change: 'added' | 'changed' | ''; visiblePorts: NodeSide[];
  drop?: { side: NodeSide; blocked: boolean };
  edit?: LabelEditor;
  connector?: { add: (anchor: string, side: NodeSide) => void;
    start: (event: ConnectorEvent, anchor: string, side: NodeSide) => void;
    move: (event: ConnectorEvent) => void; end: (event: ConnectorEvent) => void; cancel: (event: ConnectorEvent) => void };
}, 'system'>;

function openSlot(start: Point, step: Point, occupied: Iterable<Point>) {
  const existing = [...occupied];
  let point = start;
  while (existing.some((entry) => Math.abs(entry.x - point.x) < nodeWidth + gapX && Math.abs(entry.y - point.y) < nodeHeight + gapY)) {
    point = { x: point.x + step.x, y: point.y + step.y };
  }
  return point;
}

function beside(anchor: Point, side: NodeSide, occupied: Iterable<Point>) {
  const offset = offsets[side];
  return openSlot({ x: anchor.x + offset.x, y: anchor.y + offset.y }, offset, occupied);
}

function layoutNodes(model: Diagram, compact: boolean, reserved?: Point) {
  const locations = new Map<string, Point>();
  const occupied = () => reserved ? [...locations.values(), reserved] : locations.values();
  for (const node of model.nodes) {
    const pinned = model.overrides?.find(({ id, pinned }) => id === node.id && !!pinned);
    if (pinned?.x !== undefined && pinned.y !== undefined) locations.set(node.id, { x: pinned.x, y: pinned.y });
  }

  const ranks = diagramRanks(model);
  if (model.direction === 'radial') {
    for (const [depth, level] of ranks.entries()) {
      const radius = depth ? Math.max(depth * 280, level.length * 58) : level.length > 1 ? level.length * 46 : 0;
      level.forEach((id, index) => {
        const angle = index / level.length * Math.PI * 2 - Math.PI / 2;
        const point = { x: Math.round(Math.cos(angle) * radius), y: Math.round(Math.sin(angle) * radius) };
        if (!locations.has(id)) locations.set(id, openSlot(point, offsets.bottom, occupied()));
      });
    }
  } else if (model.direction === 'TB') {
    ranks.forEach((level, rank) => level.forEach((id, row) => {
      if (!locations.has(id)) locations.set(id, openSlot({ x: row * 270, y: rank * 145 }, offsets.right, occupied()));
    }));
  } else {
    const columns = compact ? 2 : 3;
    let y = 0;
    for (let start = 0; start < ranks.length; start += columns) {
      const group = ranks.slice(start, start + columns);
      group.forEach((level, column) => level.forEach((id, row) => {
        const x = (start / columns % 2 ? columns - 1 - column : column) * 270;
        if (!locations.has(id)) locations.set(id, openSlot({ x, y: y + row * 145 }, offsets.bottom, occupied()));
      }));
      y += Math.max(...group.map((level) => level.length)) * 145;
    }
  }

  for (const [index, node] of model.nodes.entries()) {
    if (locations.has(node.id)) continue;
    const hint = node.meta?.athenaPlacement;
    const anchor = hint && locations.get(hint.anchor);
    const grid = { x: (index % 2) * 270, y: Math.floor(index / 2) * 145 };
    locations.set(node.id, anchor && hint ? beside(anchor, hint.side, occupied()) : openSlot(grid, offsets.bottom, occupied()));
  }
  return locations;
}

const nodeIcons: Record<string, typeof Layers2> = { queue: Columns3, external: Radio, worker: Settings, function: Settings,
  database: Database, client: Monitor, decision: Diamond, note: StickyNote };
const typeLabel = (type: string) => type === 'io' ? 'Input / output' : type.slice(0, 1).toUpperCase() + type.slice(1);

const SystemNode = memo(function SystemNode({ data, selected }: NodeProps<GraphNode>) {
  const Icon = nodeIcons[data.type] ?? Layers2;
  const edit = data.edit;
  return (
    <div className="system-node" data-change={data.change} data-selected={selected || !!edit} data-editing={!!edit}
      data-connect={data.drop ? data.drop.blocked ? 'blocked' : 'ready' : undefined}>
      {nodeSides.map((side) => (
        <Fragment key={side}>
          <Handle className="system-port" id={side} position={ports[side]} type="target" data-visible={data.visiblePorts.includes(side)}
            data-magnet={data.drop?.side === side && !data.drop.blocked} />
          <Handle className="system-port" id={side} position={ports[side]} type="source" data-visible={false} />
        </Fragment>
      ))}
      <Icon className="system-icon" size={25} strokeWidth={1.8} aria-hidden="true" />
      {edit ? <NodeLabel type={data.type} edit={edit} /> : <div className="system-label"><strong title={data.text}>{data.text}</strong><span>{data.meta?.description ?? typeLabel(data.type)}</span></div>}
      {data.connector && selected && nodeSides.map((side) => (
        <Button key={side} type="button" variant="outline" size="icon-sm" data-side={side} className="node-insert nodrag nopan"
          aria-label={'Add connected node ' + side + ' of ' + data.text} aria-keyshortcuts="Shift+Enter"
          title="Drag to connect boxes. Click to add a box."
          onPointerDown={(event) => data.connector?.start(event, data.id, side)}
          onPointerMove={(event) => data.connector?.move(event)} onPointerUp={(event) => data.connector?.end(event)}
          onPointerCancel={(event) => data.connector?.cancel(event)} onLostPointerCapture={(event) => data.connector?.cancel(event)}
          onClick={(event) => { event.stopPropagation(); if (event.detail === 0) data.connector?.add(data.id, side); }}><Plus /></Button>
      ))}
    </div>
  );
});
const nodeTypes = { system: SystemNode };

type RoutedEdge = Edge<{ points: Point[] }, 'routed'>;

function wireShape(route: Point[]) {
  const points = route.filter((point, index, path) => index === 0 || point.x !== path[index - 1].x || point.y !== path[index - 1].y);
  const distance = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const step = (a: Point, b: Point, amount: number) => `${a.x + Math.sign(b.x - a.x) * amount} ${a.y + Math.sign(b.y - a.y) * amount}`;
  let path = `M ${points[0].x} ${points[0].y}`;
  let labelX = points[0].x;
  let labelY = points[0].y;
  let longest = 0;
  for (let index = 1; index < points.length; index++) {
    const before = points[index - 1];
    const corner = points[index];
    const after = points[index + 1];
    const segment = distance(before, corner);
    if (segment > longest) {
      longest = segment;
      labelX = (before.x + corner.x) / 2;
      labelY = (before.y + corner.y) / 2;
    }
    const radius = after ? Math.min(12, segment / 2, distance(corner, after) / 2) : 0;
    path += after ? ` L ${step(corner, before, radius)} Q ${corner.x} ${corner.y} ${step(corner, after, radius)}` : ` L ${corner.x} ${corner.y}`;
  }
  return { path, labelX, labelY };
}

function DiagramWire({ id, data, style, markerEnd, label, interactionWidth }: EdgeProps<RoutedEdge>) {
  if (!data) return null;
  return <BaseEdge id={id} {...wireShape(data.points)} style={style} markerEnd={markerEnd} label={label} interactionWidth={interactionWidth} />;
}
const edgeTypes = { routed: DiagramWire };

function NodeLabel({ type, edit }: { type: string; edit: LabelEditor }) {
  const label = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = label.current;
    if (!node) return;
    node.textContent = edit.initial;
    const focus = () => {
      node.focus({ preventScroll: true });
      window.getSelection()?.selectAllChildren(node);
    };
    focus();
    // The pointer's trailing click can blur the box when its source handle disappears.
    const frame = requestAnimationFrame(() => { if (document.activeElement === document.body) focus(); });
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div className="system-label node-label-edit nodrag nopan nowheel" onClick={(event) => event.stopPropagation()}>
    <div ref={label} contentEditable={edit.saving ? false : 'plaintext-only'} role="textbox" aria-label="Node name" aria-readonly={edit.saving}
      tabIndex={0} spellCheck={false} data-placeholder="Name this box" className="node-edit-name"
      onInput={(event) => {
        const current = event.currentTarget;
        const original = current.innerText;
        const text = original.replace(/[\r\n]+/g, ' ').slice(0, 300);
        if (text !== original) {
          current.textContent = text;
          window.getSelection()?.collapse(current, current.childNodes.length);
        }
        edit.change(text);
      }} onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        event.stopPropagation();
        if (event.key === 'Enter') { event.preventDefault(); edit.save(); }
        if (event.key === 'Escape') { event.preventDefault(); edit.cancel(); }
      }} />
    {edit.kinds.length ? <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="xs" className="node-kind-button" aria-label={'Box type: ' + typeLabel(type)} disabled={edit.saving}>
          {typeLabel(type)}<ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent aria-label="Box type" onCloseAutoFocus={(event) => { event.preventDefault(); label.current?.focus({ preventScroll: true }); }}>
        {edit.kinds.map((kind) => {
          const Icon = nodeIcons[kind] ?? Layers2;
          return <DropdownMenuItem key={kind} onSelect={() => edit.setKind(kind)}><Icon />{typeLabel(kind)}</DropdownMenuItem>;
        })}
      </DropdownMenuContent>
    </DropdownMenu> : <span>{typeLabel(type)}</span>}
  </div>;
}

type GraphProps = {
  id: string;
  current: Diagram;
  visible: Diagram;
  showChanges: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  editing?: {
    base: string; saving: boolean; save: (change: NodeUpdate) => Promise<string | null>;
    move: (change: NodeMove) => Promise<string | null>;
    remove: (base: string, node: string) => Promise<string | null>;
    connector: (base: string, change: ConnectorChange) => Promise<string | null>;
    canUndo: boolean; canRedo: boolean; restore: (direction: 'undo' | 'redo') => Promise<boolean>;
  };
};

export function DiagramCanvas(props: GraphProps) {
  return <ReactFlowProvider><Graph {...props} /></ReactFlowProvider>;
}

function Graph({ id, current, visible, showChanges, selected, onSelect, editing }: GraphProps) {
  const container = useRef<HTMLDivElement>(null);
  const draftId = useId();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [initialized, setInitialized] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftLabel = useRef('');
  const [wire, setWire] = useState<Wire | null>(null);
  const [notice, setNotice] = useState('');
  const [edgeLabel, setEdgeLabel] = useState<EdgeLabelDraft | null>(null);
  const [edgeAnchor, setEdgeAnchor] = useState<Point | null>(null);
  const pull = useRef<Pull | null>(null);
  const wireFrame = useRef<number | null>(null);
  const [dragging, setDragging] = useState<{ id: string; position: Point } | null>(null);
  const drag = useRef<{ id: string; base: string; start: Point } | null>(null);
  const compact = size.width > 0 && size.width < 575;
  const { setViewport, getViewport, zoomIn, zoomOut, flowToScreenPosition, screenToFlowPosition } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const reservation = draft && !draft.node ? draft.location : undefined;
  const placements = useMemo(() => layoutNodes(visible, compact, reservation), [visible, compact, reservation]);
  const locations = useMemo(() => {
    const next = new Map(placements);
    if (dragging) next.set(dragging.id, dragging.position);
    if (reservation) next.set(draftId, reservation);
    return next;
  }, [placements, dragging, reservation, draftId]);
  const points = Array.from(locations.values());
  const kinds = diagramNodeKinds[visible.kind];
  const left = Math.min(0, ...points.map(({ x }) => x));
  const top = Math.min(0, ...points.map(({ y }) => y));
  const diagramWidth = Math.max(0, ...points.map(({ x }) => x)) + nodeWidth - left;
  const diagramHeight = Math.max(0, ...points.map(({ y }) => y)) + nodeHeight + 24 - top;

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => () => {
    if (wireFrame.current !== null) cancelAnimationFrame(wireFrame.current);
  }, []);
  useLayoutEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const fitViewport = useCallback(() => {
    const inset = compact ? 66 : 56;
    if (size.width <= inset || size.height < 48) return;
    const factor = Math.max(0.2, Math.min(1, (size.width - inset) / diagramWidth, (size.height - 90) / diagramHeight));
    const y = Math.max(26, (size.height - 60 - diagramHeight * factor) / 2);
    void setViewport({ x: Math.max(18, (size.width - diagramWidth * factor) / 2) - left * factor, y: y - top * factor, zoom: factor });
  }, [compact, size, setViewport, diagramWidth, diagramHeight, left, top]);

  const fitWhenOpening = useEffectEvent(fitViewport);
  useLayoutEffect(() => {
    if (initialized) fitWhenOpening();
  }, [initialized, size]);

  function reveal(location: Point) {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const screen = flowToScreenPosition(location);
    const { x, y, zoom } = getViewport();
    const inside = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(value, maximum));
    const dx = inside(screen.x, bounds.left + 28, bounds.right - 26 - nodeWidth * zoom) - screen.x;
    const dy = inside(screen.y, bounds.top + 24, bounds.bottom - 72 - nodeHeight * zoom) - screen.y;
    if (dx || dy) void setViewport({ x: x + dx, y: y + dy, zoom });
  }

  function startDraft(location: Point, connection?: Connection) {
    if (!editing || editing.saving || draft) return;
    setNotice('');
    draftLabel.current = '';
    setDraft({ location, connection, base: editing.base, label: '', kind: kinds[0] });
    reveal(location);
  }

  function addConnected(anchor: string, side: NodeSide, end?: Point) {
    const source = locations.get(anchor);
    if (!source) return;
    const offset = offsets[side];
    const origin = diagramPort({ x: 0, y: 0 }, opposite[side]);
    const aim = end ? { x: end.x - origin.x, y: end.y - origin.y } : { x: source.x + offset.x, y: source.y + offset.y };
    const fixed = (visible.overrides ?? []).filter(({ pinned, id }) => pinned && id !== anchor)
      .flatMap(({ id }) => { const position = placements.get(id); return position ? [position] : []; });
    const location = nearestBoxPosition({ x: Math.round(aim.x), y: Math.round(aim.y) }, [source, ...fixed]);
    startDraft(location, { anchor, side });
  }

  function stopPull() {
    pull.current = null;
    if (wireFrame.current !== null) cancelAnimationFrame(wireFrame.current);
    wireFrame.current = null;
    setWire(null);
  }

  function startPull(event: ConnectorEvent, anchor: string, side: NodeSide) {
    if (event.button !== 0 || !event.isPrimary || pull.current || !editing || editing.saving || draft) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    setNotice('');
    setWire(null);
    const screen = { x: event.clientX, y: event.clientY };
    pull.current = { anchor, side, base: editing.base, pointer: event.pointerId, start: screen, screen, moved: false };
  }

  function targetAt(screen: Point, point: Point, anchor: string, side: NodeSide): WireTarget | undefined {
    const element = container.current?.ownerDocument.elementFromPoint(screen.x, screen.y)?.closest('.react-flow__node');
    const hit = element && container.current?.contains(element) ? element.getAttribute('data-id') : null;
    const magnet = 7 / getViewport().zoom;
    const target = hit ? locations.get(hit) : undefined;
    const match = hit && target ? [hit, target] as const : [...locations].reverse().find(([, box]) =>
      point.x >= box.x - magnet && point.x <= box.x + nodeWidth + magnet && point.y >= box.y - magnet && point.y <= box.y + nodeHeight + magnet);
    if (!match) return;
    const [id, location] = match;
    const distances = { left: Math.abs(point.x - location.x), right: Math.abs(point.x - location.x - nodeWidth),
      top: Math.abs(point.y - location.y), bottom: Math.abs(point.y - location.y - nodeHeight) };
    const nearest = nodeSides.reduce((best, candidate) => distances[candidate] < distances[best] ? candidate : best, opposite[side]);
    const targetSide = distances[nearest] <= 28 ? nearest : opposite[side];
    return { id, side: targetSide, location, issue: connectorProblem(visible, anchor, id) };
  }

  function canvasHit(screen: Point) {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds || screen.x < bounds.left || screen.x >= bounds.right || screen.y < bounds.top || screen.y >= bounds.bottom) return;
    const element = container.current?.ownerDocument.elementFromPoint(screen.x, screen.y);
    return element && container.current?.contains(element) && !element.closest('.canvas-dock, .edge-tools, a') ? bounds : undefined;
  }

  function trackPull() {
    wireFrame.current = null;
    const active = pull.current;
    if (!active?.moved) return;
    const { anchor, side, base, screen } = active;
    const end = screenToFlowPosition(screen);
    const bounds = canvasHit(screen);
    const target = bounds ? targetAt(screen, end, anchor, side) : undefined;
    setWire({ anchor, side, base, end, target });
    if (!bounds || target) return;
    const pan = (point: number, start: number, end: number) => Math.max(0, 32 - (point - start)) * .24 - Math.max(0, 32 - (end - point)) * .24;
    const dx = pan(screen.x, bounds.left, bounds.right);
    const dy = pan(screen.y, bounds.top, bounds.bottom);
    if (dx || dy) {
      const { x, y, zoom } = getViewport();
      void setViewport({ x: x + dx, y: y + dy, zoom });
      wireFrame.current = requestAnimationFrame(trackPull);
    }
  }

  function movePull(event: ConnectorEvent) {
    const active = pull.current;
    if (!active || active.pointer !== event.pointerId) return;
    const screen = { x: event.clientX, y: event.clientY };
    active.screen = screen;
    active.moved ||= Math.hypot(screen.x - active.start.x, screen.y - active.start.y) >= 6;
    if (!active.moved) return;
    if (wireFrame.current === null) wireFrame.current = requestAnimationFrame(trackPull);
  }

  async function connectExisting(connection: Connection & { base: string }, target: WireTarget) {
    if (!editing || editing.saving) return;
    if (target.issue) { setNotice(target.issue); return; }
    const saved = await editing.connector(connection.base, { operation: 'add', from: connection.anchor, to: target.id,
      ports: { from: connection.side, to: target.side } });
    if (saved) selectConnector(saved);
  }

  function endPull(event: ConnectorEvent) {
    const active = pull.current;
    if (!active || active.pointer !== event.pointerId) return;
    const screen = { x: event.clientX, y: event.clientY };
    stopPull();
    if (!canvasHit(screen)) return;
    if (!active.moved) { addConnected(active.anchor, active.side); return; }
    const point = screenToFlowPosition(screen);
    const target = targetAt(screen, point, active.anchor, active.side);
    if (target) void connectExisting(active, target);
    else addConnected(active.anchor, active.side, point);
  }

  function keyboardConnection(connection: Connection & { base: string }, step: number, current?: string) {
    const source = locations.get(connection.anchor);
    if (!source) return;
    const choices = [...locations].filter(([target]) => !connectorProblem(visible, connection.anchor, target));
    choices.sort((a, b) => Math.hypot(a[1].x - source.x, a[1].y - source.y) - Math.hypot(b[1].x - source.x, b[1].y - source.y));
    if (!choices.length) { setNotice('Add another box or start from a different box.'); return; }
    const index = choices.findIndex(([target]) => target === current);
    const [id, location] = choices[(index + step + choices.length) % choices.length];
    const side = opposite[connection.side];
    setNotice('');
    setWire({ ...connection, end: diagramPort(location, side), target: { id, side, location, issue: null }, keyboard: true });
    reveal(location);
  }

  function addFree(screen?: Point) {
    if (!editing || editing.saving || draft) return;
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const center = screenToFlowPosition(screen ?? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    const location = nearestBoxPosition({ x: Math.round(center.x - nodeWidth / 2), y: Math.round(center.y - nodeHeight / 2) }, locations.values());
    startDraft(location);
  }

  function quickAdd() {
    if (selected && locations.has(selected)) addConnected(selected, visible.direction === 'TB' ? 'bottom' : 'right');
    else addFree();
  }

  function rename(node: GraphNode) {
    if (!editing || editing.saving || draft) return;
    draftLabel.current = node.data.text;
    setDraft({ location: node.position, base: editing.base, label: node.data.text, node: node.id, kind: node.data.type });
  }

  function cancel() {
    if (editing?.saving) return;
    setDraft(null);
    container.current?.focus({ preventScroll: true });
  }

  async function save() {
    const label = draftLabel.current.trim();
    if (!editing || editing.saving || !draft || !label) return;
    const saved = await editing.save({
      base: draft.base, text: label, node: draft.node, connection: draft.connection,
      nodeKind: draft.node ? undefined : draft.kind,
      position: draft.node ? undefined : draft.location,
    });
    if (saved) {
      setDraft(null);
      onSelect(saved);
      container.current?.focus({ preventScroll: true });
    }
  }

  function finishDraft() {
    if (draftLabel.current.trim()) void save();
    else cancel();
  }

  function selectConnector(id: string, point?: Point) {
    setEdgeAnchor(point ?? null);
    setNotice('');
    onSelect(id);
  }

  async function removeConnector(id: string) {
    if (!editing || editing.saving) return;
    const saved = await editing.connector(editing.base, { operation: 'remove', edge: id });
    if (saved) { onSelect(null); container.current?.focus({ preventScroll: true }); }
  }

  async function removeNode(id: string) {
    if (!editing || editing.saving) return;
    const saved = await editing.remove(editing.base, id);
    if (saved) { onSelect(null); container.current?.focus({ preventScroll: true }); }
  }

  function editConnectorLabel(id: string) {
    const edge = visible.edges.find((edge) => edge.id === id);
    if (!editing || editing.saving || !edge) return;
    setEdgeLabel({ id, base: editing.base, label: edge.label ?? '' });
  }

  async function saveConnectorLabel() {
    if (!edgeLabel || !editing || editing.saving) return;
    const saved = await editing.connector(edgeLabel.base, { operation: 'label', edge: edgeLabel.id, label: edgeLabel.label });
    if (saved) { setEdgeLabel(null); container.current?.focus({ preventScroll: true }); }
  }

  async function savePosition(id: string, position: Point, base: string) {
    if (!editing) return;
    const preserve = visible.nodes.flatMap((node) => {
      const existing = placements.get(node.id);
      return existing && node.meta?.athenaPlacement?.anchor === id ? [{ id: node.id, ...existing }] : [];
    });
    await editing.move({ node: id, base, ...position, preserve });
    setDragging(null);
  }

  const changes = useMemo(() => showChanges ? diagramDiff(current, visible) : null, [current, visible, showChanges]);
  const draftKind = reservation ? draft?.kind : undefined;
  const link = draft?.connection;
  const liveNodes = useMemo(() => draftKind ? [...visible.nodes, { id: draftId, type: draftKind, text: 'New box',
    ...(link ? { meta: { athenaPlacement: link } } : {}) } as DiagramNode] : visible.nodes, [visible.nodes, draftKind, link, draftId]);
  const edges = useMemo<Edge[]>(() => {
    const elements = new Map(liveNodes.map((node) => [node.id, node]));
    const liveEdges: Diagram['edges'] = link && locations.has(link.anchor) ? [...visible.edges, { id: draftId + '-edge', from: link.anchor, to: draftId }] : visible.edges;
    const routed = new Map<string, Set<string>>();
    return liveEdges.map((edge) => {
      const from = locations.get(edge.from)!;
      const to = locations.get(edge.to)!;
      const inferred: [NodeSide, NodeSide] = edge.from === edge.to ? ['right', 'bottom'] :
        Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x >= from.x ? ['right', 'left'] : ['left', 'right']) :
          (to.y >= from.y ? ['bottom', 'top'] : ['top', 'bottom']);
      const reverse = edge.from !== edge.to && routed.get(edge.to)?.has(edge.from);
      const hint = elements.get(edge.to)?.meta?.athenaPlacement;
      let [sourceHandle, targetHandle]: [NodeSide, NodeSide] = edge.athenaPorts ? [edge.athenaPorts.from, edge.athenaPorts.to] : reverse ?
        (inferred[0] === 'left' || inferred[0] === 'right' ? ['bottom', 'bottom'] : ['left', 'left']) :
        hint?.anchor === edge.from ? [hint.side, inferred[1] === hint.side ? hint.side : opposite[hint.side]] : inferred;
      if (!routed.has(edge.from)) routed.set(edge.from, new Set());
      routed.get(edge.from)?.add(edge.to);
      const added = changes?.edges.added.some(({ id }) => id === edge.id);
      const changed = changes?.edges.changed.some(({ id }) => id === edge.id);
      const focused = selected === edge.id;
      const preview = edge.to === draftId;
      const color = preview || focused || changed ? '#315bd6' : added ? '#17834a' : '#657184';
      const obstructions = [...locations].filter(([id]) => id !== edge.from && id !== edge.to).map(([, point]) => point);
      let path = routeDiagramWire(from, sourceHandle, to, targetHandle, obstructions, reverse ? 26 : 18, reverse && !!edge.athenaPorts);
      if (!path) {
        for (const side of nodeSides) {
          const source = edge.athenaPorts?.from ?? (hint?.anchor === edge.from ? hint.side : side);
          path = routeDiagramWire(from, source, to, side, obstructions);
          if (path) { sourceHandle = source; targetHandle = side; break; }
        }
      }
      return {
        id: edge.id, source: edge.from, target: edge.to, sourceHandle, targetHandle,
        ...(path ? { type: 'routed', data: { points: path } } : { type: 'smoothstep', pathOptions: { borderRadius: 14, offset: reverse ? 28 : 18 } }),
        label: focused && !edgeLabel ? edge.label : undefined, interactionWidth: 22,
        style: { stroke: color, strokeWidth: preview || focused ? 2.4 : 1.65, strokeDasharray: added ? '8 5' : undefined },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
        selectable: !preview, focusable: !preview,
        ariaLabel: (elements.get(edge.from)?.text ?? edge.from) + ' to ' + (elements.get(edge.to)?.text ?? edge.to) + (edge.label ? ', ' + edge.label : ''),
      };
    });
  }, [changes, draftId, edgeLabel?.id, link, liveNodes, locations, selected, visible.edges]);

  const nodes: GraphNode[] = liveNodes.map((node) => ({
    id: node.id, type: 'system', position: locations.get(node.id)!, width: nodeWidth, height: nodeHeight,
    selected: draft ? (draft.node ?? draftId) === node.id : selected === node.id,
    ariaLabel: node.text + ', ' + (node.meta?.description ?? typeLabel(node.type)),
    data: {
      ...node, change: changes?.nodes.added.some(({ id }) => id === node.id) ? 'added' :
        changes?.nodes.changed.some(({ id }) => id === node.id) ? 'changed' : '',
      drop: wire?.target?.id === node.id ? { side: wire.target.side, blocked: !!wire.target.issue } : undefined,
      edit: draft && editing && (draft.node ?? draftId) === node.id ? {
        initial: draft.label, saving: editing.saving, kinds: draft.node ? [] : kinds,
        setKind: (kind) => setDraft((active) => active ? { ...active, kind } : null),
        change: (text) => { draftLabel.current = text; }, save: () => void save(), cancel,
      } : undefined,
      connector: editing && !draft && !dragging && !editing.saving ? {
        add: addConnected, start: startPull, move: movePull, end: endPull,
        cancel: (event) => { if (pull.current?.pointer === event.pointerId) stopPull(); },
      } : undefined,
      visiblePorts: edges.flatMap((edge) => [
        ...(edge.source === node.id ? [edge.sourceHandle as NodeSide] : []),
        ...(edge.target === node.id ? [edge.targetHandle as NodeSide] : []),
      ]),
    },
  }));
  const wireStart = wire ? locations.get(wire.anchor) : undefined;
  const snap = wire?.target && !wire.target.issue ? wire.target : undefined;
  const wireEnd = snap ? diagramPort(snap.location, snap.side) : wire?.end;
  const wirePreview = wire && wireStart && snap ? routeDiagramWire(wireStart, wire.side, snap.location, snap.side,
    [...locations].filter(([id]) => id !== wire.anchor && id !== snap.id).map(([, point]) => point),
    18, visible.edges.some((edge) => edge.from === snap.id && edge.to === wire.anchor)) : undefined;
  const targetTitle = wire?.keyboard && liveNodes.find((node) => node.id === wire.target?.id)?.text;
  const wireCaption = wire?.target?.issue || notice || (wire?.keyboard ? `${targetTitle || 'Choose a box'} · Arrow keys to choose · Enter to connect` :
    wire?.target ? 'Release to connect' : wire ? 'Drop on a box to connect, or on the canvas to add one' : '');
  const selectedEdge = visible.edges.find((edge) => edge.id === selected);
  const toolEdge = selectedEdge && editing && !draft && !wire ? selectedEdge : undefined;
  const edgePoint = (() => {
    if (!toolEdge) return;
    if (edgeAnchor) return edgeAnchor;
    const route = edges.find((edge) => edge.id === toolEdge.id)?.data?.points as Point[] | undefined;
    if (route) { const { labelX: x, labelY: y } = wireShape(route); return { x, y }; }
    const a = locations.get(toolEdge.from)!;
    const b = locations.get(toolEdge.to)!;
    return { x: (a.x + b.x + nodeWidth) / 2, y: (a.y + b.y + nodeHeight) / 2 };
  })();

  return (
    <div className="diagram-canvas" id={id} aria-label="Diagram canvas" ref={container} tabIndex={0} data-editable={!!editing} data-pulling={!!wire}
      onKeyDownCapture={(event) => {
        if (pull.current && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); stopPull(); return; }
        if (wire?.keyboard) {
          const arrows = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
          if (event.key === 'Tab') { setWire(null); return; }
          if (event.key !== 'Escape' && event.key !== 'Enter' && !arrows.includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          if (event.key === 'Escape') setWire(null);
          else if (event.key === 'Enter' && wire.target && !event.repeat) { setWire(null); void connectExisting(wire, wire.target); }
          else if (arrows.includes(event.key)) keyboardConnection(wire, arrows.indexOf(event.key) < 2 ? 1 : -1, wire.target?.id);
          return;
        }
        if (!editing || draft || dragging || edgeLabel || event.altKey || event.repeat) return;
        const element = event.target instanceof Element ? event.target : null;
        const modifier = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();
        const handle = element?.closest<HTMLButtonElement>('.node-insert');
        const nodeId = element?.closest('.react-flow__node')?.getAttribute('data-id') ?? selected;
        if (!modifier && !editing.saving && nodeId && locations.has(nodeId) &&
            (handle ? event.shiftKey && event.key === 'Enter' : key === 'c' && !element?.closest('button, input, textarea, [contenteditable]'))) {
          event.preventDefault(); event.stopPropagation();
          const side = (handle?.dataset.side as NodeSide | undefined) ?? (visible.direction === 'TB' ? 'bottom' : 'right');
          keyboardConnection({ anchor: nodeId, side, base: editing.base }, 1);
          return;
        }
        if (element?.closest('button, input, textarea, select, [contenteditable], [role="textbox"]')) return;
        if (!modifier && selectedEdge && ['Delete', 'Backspace', 'Enter', 'Escape'].includes(event.key)) {
          event.preventDefault(); event.stopPropagation();
          if (event.key === 'Enter') editConnectorLabel(selectedEdge.id);
          else if (event.key === 'Escape') onSelect(null);
          else void removeConnector(selectedEdge.id);
          return;
        }
        if (!modifier && event.key === 'Delete' && selected && !wire && !editing.saving && visible.nodes.some(({ id }) => id === selected)) {
          event.preventDefault(); event.stopPropagation();
          void removeNode(selected);
          return;
        }
        if (modifier && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
          event.preventDefault();
          const redo = event.shiftKey || event.key.toLowerCase() === 'y';
          if (redo ? editing.canRedo : editing.canUndo) void editing.restore(redo ? 'redo' : 'undo');
        } else if ((!modifier && event.key.toLowerCase() === 'n') || (modifier && event.key === 'Enter')) {
          event.preventDefault();
          quickAdd();
        } else if (!modifier && event.key.startsWith('Arrow') && event.target instanceof Element) {
          const id = event.target.closest('.react-flow__node')?.getAttribute('data-id');
          const start = id ? placements.get(id) : null;
          if (!id || !start || editing.saving) return;
          const direction = event.key.slice(5).toLowerCase() as NodeSide;
          if (!Object.hasOwn(offsets, direction)) return;
          event.preventDefault();
          event.stopPropagation();
          const step = offsets[direction];
          const distance = event.shiftKey ? 40 : 10;
          const position = { x: start.x + Math.sign(step.x) * distance, y: start.y + Math.sign(step.y) * distance };
          setDragging({ id, position });
          void savePosition(id, position, editing.base);
        }
      }}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onInit={() => setInitialized(true)}
        nodesDraggable={!!editing && !editing.saving && !draft && !wire} nodeDragThreshold={4}
        nodesConnectable={false} deleteKeyCode={null} minZoom={0.2} maxZoom={1.75} zoomOnDoubleClick={false}
        onNodeDragStart={(_, node) => {
          if (!editing) return;
          const start = placements.get(node.id);
          if (!start) return;
          drag.current = { id: node.id, base: editing.base, start };
          onSelect(node.id);
        }}
        onNodeDrag={(_, node) => { if (drag.current?.id === node.id) setDragging({ id: node.id, position: node.position }); }}
        onNodeDragStop={(_, node) => {
          const active = drag.current;
          drag.current = null;
          if (!active || active.id !== node.id || (active.start.x === node.position.x && active.start.y === node.position.y)) {
            setDragging(null);
            return;
          }
          setDragging({ id: node.id, position: node.position });
          void savePosition(node.id, node.position, active.base);
        }}
        onNodeClick={(_, node) => {
          if (wire?.keyboard) {
            const issue = connectorProblem(visible, wire.anchor, node.id);
            if (issue) { setNotice(issue); return; }
            setWire(null);
            void connectExisting(wire, { id: node.id, location: node.position, side: opposite[wire.side], issue: null });
          } else if (!draft) {
            setEdgeLabel(null); setNotice(''); onSelect(node.id);
            if (!container.current?.contains(document.activeElement)) container.current?.focus({ preventScroll: true });
          }
          else if ((draft.node ?? draftId) !== node.id) finishDraft();
        }}
        onNodeDoubleClick={(_, node) => rename(node)}
        onEdgeClick={(event, edge) => {
          if (draft || wire) return;
          if (edgeLabel?.id !== edge.id) setEdgeLabel(null);
          selectConnector(edge.id, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
          if (event.detail === 2) editConnectorLabel(edge.id);
        }}
        onNodesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (!draft && !wire && selection?.type === 'select') onSelect(selection.id);
        }}
        onEdgesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (!draft && !wire && selection?.type === 'select') selectConnector(selection.id);
        }}
        onPaneClick={(event) => {
          if (draft) { finishDraft(); return; }
          if (wire?.keyboard) { setWire(null); return; }
          setEdgeLabel(null);
          setNotice('');
          onSelect(null);
          if (event.detail === 2) addFree({ x: event.clientX, y: event.clientY });
        }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} color="#aeb9cf" />
        {wire && wireStart && wireEnd && <ViewportPortal><svg className="connector-wire" data-blocked={!!wire.target?.issue} width="1" height="1" aria-hidden="true">
          <path d={wirePreview ? wireShape(wirePreview).path : wirePath(diagramPort(wireStart, wire.side), wireEnd, wire.side, snap?.side)} />
          <circle cx={wireEnd.x} cy={wireEnd.y} r="4" />
        </svg></ViewportPortal>}
        {edgePoint && toolEdge && editing && <ViewportPortal>
          <div className="edge-tools nodrag nopan nowheel" role="group" aria-label="Connector actions"
            style={{ left: edgePoint.x, top: edgePoint.y, transform: `translate(-50%, calc(-100% - ${10 / zoom}px)) scale(${1 / zoom})` }}
            onClick={(event) => event.stopPropagation()}>
            {edgeLabel?.id === toolEdge.id ? <form onSubmit={(event) => { event.preventDefault(); void saveConnectorLabel(); }}>
              <Input autoFocus aria-label="Connector label" placeholder="Connector label" value={edgeLabel.label} maxLength={300} readOnly={editing.saving}
                onChange={(event) => setEdgeLabel({ ...edgeLabel, label: event.target.value })} onKeyDown={(event) => {
                  if (event.key === 'Escape') { event.stopPropagation(); setEdgeLabel(null); container.current?.focus({ preventScroll: true }); }
                }} />
              <Button type="submit" size="icon-sm" variant="ghost" disabled={editing.saving} aria-label="Save connector label"><Check /></Button>
            </form> : <>
              <Button type="button" size="sm" variant="ghost" disabled={editing.saving} onClick={() => editConnectorLabel(toolEdge.id)}><Pencil />Label</Button>
              <Button type="button" size="icon-sm" variant="ghost" disabled={editing.saving} aria-label="Remove connector" title="Remove connector (Delete)" onClick={() => void removeConnector(toolEdge.id)}><Trash2 /></Button>
            </>}
          </div>
        </ViewportPortal>}
      </ReactFlow>
      {wireCaption && <div className="connector-caption" data-blocked={!!(wire?.target?.issue || notice)} role="status">{wireCaption}</div>}
      {editing && !liveNodes.length && <Button variant="outline" className="canvas-first-node" onClick={() => addFree()}><Plus />Add first box</Button>}
      <div className="canvas-dock" aria-label="Canvas tools">
        {editing && <>
          {liveNodes.length > 0 && <><Button variant="ghost" size="sm" title="Add node (N)" onClick={quickAdd} disabled={!!draft || !!dragging || !!wire || editing.saving}><Plus />Add node</Button>
          <span className="tool-divider" />
          </>}
          <Button variant="ghost" size="icon-sm" title="Undo" aria-label="Undo diagram edit"
            disabled={!editing.canUndo || editing.saving || !!draft || !!dragging} onClick={() => void editing.restore('undo')}><Undo2 /></Button>
          <Button variant="ghost" size="icon-sm" title="Redo" aria-label="Redo diagram edit"
            disabled={!editing.canRedo || editing.saving || !!draft || !!dragging} onClick={() => void editing.restore('redo')}><Redo2 /></Button>
          <span className="tool-divider" />
        </>}
        <Button aria-label="Zoom out" title="Zoom out" size="icon-sm" variant="ghost" onClick={() => void zoomOut({ duration: 120 })}><Minus /></Button>
        <span className="canvas-scale">{Math.round(zoom * 100)}%</span>
        <Button aria-label="Zoom in" title="Zoom in" size="icon-sm" variant="ghost" onClick={() => void zoomIn({ duration: 120 })}><Plus /></Button>
        <Button aria-label="Fit diagram" title="Fit diagram" size="icon-sm" variant="ghost" onClick={fitViewport}><Maximize /></Button>
      </div>
    </div>
  );
}
