import { Fragment, memo, useCallback, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Background, BackgroundVariant, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, ViewportPortal,
  useReactFlow, useStore, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import { Check, Columns3, Layers2, Maximize, Minus, Plus, Radio, Redo2, Settings, Undo2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { diagramDiff, nodeSides, type Diagram, type DiagramNode, type NodeSide } from '../../../../packages/core/src/workspace.ts';
import { diagramRanks, type Point } from '../../../../packages/core/src/diagram-layout.ts';
import type { Action } from '../../../../packages/core/src/workflow.ts';

const nodeWidth = 214;
const nodeHeight = 82;
const ports: Record<NodeSide, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };
const offsets: Record<NodeSide, Point> = {
  left: { x: -270, y: 0 }, right: { x: 270, y: 0 },
  top: { x: 0, y: -145 }, bottom: { x: 0, y: 145 },
};

type NodeUpdate = Omit<Extract<Action, {type: 'edit-node'}>, 'type' | 'target'>;
type NodeMove = Omit<Extract<Action, {type: 'move-node'}>, 'type' | 'target'>;
type Connection = NonNullable<NodeUpdate['connection']>;
type Draft = { base: string; location: Point; label: string; node?: string; connection?: Connection };
type GraphNode = Node<DiagramNode & {
  change: 'added' | 'changed' | ''; visiblePorts: NodeSide[];
  add?: (anchor: string, side: NodeSide) => void;
}, 'system'>;

function openSlot(start: Point, step: Point, occupied: Iterable<Point>) {
  const existing = [...occupied];
  let point = start;
  while (existing.some((entry) => Math.abs(entry.x - point.x) < nodeWidth + 22 && Math.abs(entry.y - point.y) < nodeHeight + 28)) {
    point = { x: point.x + step.x, y: point.y + step.y };
  }
  return point;
}

function beside(anchor: Point, side: NodeSide, occupied: Iterable<Point>) {
  const offset = offsets[side];
  return openSlot({ x: anchor.x + offset.x, y: anchor.y + offset.y }, offset, occupied);
}

function layoutNodes(model: Diagram, compact: boolean) {
  const locations = new Map<string, Point>();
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
        if (!locations.has(id)) locations.set(id, openSlot(point, offsets.bottom, locations.values()));
      });
    }
  } else if (model.direction === 'TB') {
    ranks.forEach((level, rank) => level.forEach((id, row) => {
      if (!locations.has(id)) locations.set(id, openSlot({ x: row * 270, y: rank * 145 }, offsets.right, locations.values()));
    }));
  } else {
    const columns = compact ? 2 : 3;
    let y = 0;
    for (let start = 0; start < ranks.length; start += columns) {
      const group = ranks.slice(start, start + columns);
      group.forEach((level, column) => level.forEach((id, row) => {
        const x = (start / columns % 2 ? columns - 1 - column : column) * 270;
        if (!locations.has(id)) locations.set(id, openSlot({ x, y: y + row * 145 }, offsets.bottom, locations.values()));
      }));
      y += Math.max(...group.map((level) => level.length)) * 145;
    }
  }

  for (const [index, node] of model.nodes.entries()) {
    if (locations.has(node.id)) continue;
    const hint = node.meta?.athenaPlacement;
    const anchor = hint && locations.get(hint.anchor);
    const grid = { x: (index % 2) * 270, y: Math.floor(index / 2) * 145 };
    locations.set(node.id, anchor && hint ? beside(anchor, hint.side, locations.values()) : openSlot(grid, offsets.bottom, locations.values()));
  }
  return locations;
}

const SystemNode = memo(function SystemNode({ data, selected }: NodeProps<GraphNode>) {
  const Icon = data.type === 'queue' ? Columns3 : data.type === 'external' ? Radio : data.type === 'worker' ? Settings : Layers2;
  return (
    <div className="system-node" data-change={data.change} data-selected={selected}>
      {nodeSides.map((side) => (
        <Fragment key={side}>
          <Handle className="system-port" id={side} position={ports[side]} type="target" data-visible={data.visiblePorts.includes(side)} />
          <Handle className="system-port" id={side} position={ports[side]} type="source" data-visible={false} />
        </Fragment>
      ))}
      <Icon className="system-icon" size={25} strokeWidth={1.8} aria-hidden="true" />
      <div className="system-label"><strong title={data.text}>{data.text}</strong><span>{data.meta?.description ?? data.type}</span></div>
      {data.add && selected && nodeSides.map((side) => (
        <Button key={side} type="button" variant="outline" size="icon-sm" data-side={side} className="node-insert nodrag nopan"
          aria-label={'Add connected node ' + side + ' of ' + data.text} title={'Add connected node ' + side}
          onClick={(event) => { event.stopPropagation(); data.add?.(data.id, side); }}><Plus /></Button>
      ))}
    </div>
  );
});
const nodeTypes = { system: SystemNode };

function InlineEditor({ draft, saving, onSave, onCancel }: {
  draft: Draft; saving: boolean; onSave: (label: string) => Promise<void>; onCancel: () => void;
}) {
  const [label, setLabel] = useState(draft.label);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (label.trim() && !saving) void onSave(label);
  }
  return <form className="diagram-draft nodrag nopan nowheel" onSubmit={submit}
    style={{ left: draft.location.x, top: draft.location.y }} onPointerDown={(event) => event.stopPropagation()}
    onKeyDown={(event) => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); onCancel(); }
    }}>
    <Input ref={input} aria-label="Node name" value={label} onChange={(event) => setLabel(event.target.value)}
      placeholder="Node name" maxLength={300} readOnly={saving} />
    <Button type="submit" size="icon-sm" title="Save node (Enter)" aria-label="Save node" disabled={saving || !label.trim()}><Check /></Button>
    <Button type="button" variant="ghost" size="icon-sm" title="Cancel (Esc)" aria-label="Cancel node edit" disabled={saving} onClick={onCancel}><X /></Button>
  </form>;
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
    canUndo: boolean; canRedo: boolean; restore: (direction: 'undo' | 'redo') => Promise<boolean>;
  };
};

export function DiagramCanvas(props: GraphProps) {
  return <ReactFlowProvider><Graph {...props} /></ReactFlowProvider>;
}

function Graph({ id, current, visible, showChanges, selected, onSelect, editing }: GraphProps) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [initialized, setInitialized] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dragging, setDragging] = useState<{ id: string; position: Point } | null>(null);
  const drag = useRef<{ id: string; base: string; start: Point } | null>(null);
  const compact = size.width > 0 && size.width < 575;
  const { setViewport, getViewport, zoomIn, zoomOut, flowToScreenPosition, screenToFlowPosition } = useReactFlow();
  const zoom = useStore((state) => state.transform[2]);
  const placements = useMemo(() => layoutNodes(visible, compact), [visible, compact]);
  const locations = dragging ? new Map(placements).set(dragging.id, dragging.position) : placements;
  const points = Array.from(placements.values());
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

  function addConnected(anchor: string, side: NodeSide) {
    if (!editing || editing.saving || draft) return;
    const point = locations.get(anchor);
    if (!point) return;
    const location = beside(point, side, locations.values());
    setDraft({ location, connection: { anchor, side }, base: editing.base, label: '' });
    reveal(location);
  }

  function addFree(screen?: Point) {
    if (!editing || editing.saving || draft) return;
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const center = screenToFlowPosition(screen ?? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 });
    const location = openSlot({ x: Math.round(center.x - nodeWidth / 2), y: Math.round(center.y - nodeHeight / 2) }, offsets.bottom, locations.values());
    setDraft({ location, base: editing.base, label: '' });
    reveal(location);
  }

  function quickAdd() {
    if (selected && locations.has(selected)) addConnected(selected, visible.direction === 'TB' ? 'bottom' : 'right');
    else addFree();
  }

  function rename(node: GraphNode) {
    if (!editing || editing.saving || draft) return;
    setDraft({ location: node.position, base: editing.base, label: node.data.text, node: node.id });
  }

  function cancel() {
    if (editing?.saving) return;
    setDraft(null);
    container.current?.focus({ preventScroll: true });
  }

  async function save(label: string) {
    if (!editing || !draft) return;
    const saved = await editing.save({
      base: draft.base, text: label, node: draft.node, connection: draft.connection,
      position: draft.node ? undefined : draft.location,
    });
    if (saved) {
      setDraft(null);
      onSelect(saved);
      container.current?.focus({ preventScroll: true });
    }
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
  const labels = useMemo(() => new Map(visible.nodes.map((node) => [node.id, node.text])), [visible.nodes]);
  const routed = new Map<string, Set<string>>();
  const edges: Edge[] = visible.edges.map((edge) => {
    const from = locations.get(edge.from)!;
    const to = locations.get(edge.to)!;
    const inferred: [NodeSide, NodeSide] = edge.from === edge.to ? ['right', 'bottom'] :
      Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x >= from.x ? ['right', 'left'] : ['left', 'right']) :
        (to.y >= from.y ? ['bottom', 'top'] : ['top', 'bottom']);
    const reverse = edge.from !== edge.to && routed.get(edge.to)?.has(edge.from);
    const [sourceHandle, targetHandle]: [NodeSide, NodeSide] = reverse ?
      (inferred[0] === 'left' || inferred[0] === 'right' ? ['bottom', 'bottom'] : ['left', 'left']) : inferred;
    if (!routed.has(edge.from)) routed.set(edge.from, new Set());
    routed.get(edge.from)?.add(edge.to);
    const added = changes?.edges.added.some(({ id }) => id === edge.id);
    const changed = changes?.edges.changed.some(({ id }) => id === edge.id);
    const focused = selected === edge.id;
    const color = focused || changed ? '#315bd6' : added ? '#17834a' : '#657184';
    return {
      id: edge.id, source: edge.from, target: edge.to, sourceHandle, targetHandle,
      type: 'smoothstep', pathOptions: { borderRadius: 14, offset: reverse ? 28 : 18 },
      label: focused ? edge.label : undefined,
      style: { stroke: color, strokeWidth: focused ? 2.7 : 1.65, strokeDasharray: added ? '8 5' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
      ariaLabel: (labels.get(edge.from) ?? edge.from) + ' to ' + (labels.get(edge.to) ?? edge.to) + (edge.label ? ', ' + edge.label : ''),
    };
  });

  const nodes: GraphNode[] = visible.nodes.map((node) => ({
    id: node.id, type: 'system', position: locations.get(node.id)!,
    selected: selected === node.id, ariaLabel: node.text + ', ' + (node.meta?.description ?? node.type),
    data: {
      ...node, change: changes?.nodes.added.some(({ id }) => id === node.id) ? 'added' :
        changes?.nodes.changed.some(({ id }) => id === node.id) ? 'changed' : '',
      add: editing && !draft && !dragging && !editing.saving ? addConnected : undefined,
      visiblePorts: edges.flatMap((edge) => [
        ...(edge.source === node.id ? [edge.sourceHandle as NodeSide] : []),
        ...(edge.target === node.id ? [edge.targetHandle as NodeSide] : []),
      ]),
    },
  }));

  return (
    <div className="diagram-canvas" id={id} aria-label="Diagram canvas" ref={container} tabIndex={0} data-editable={!!editing}
      onKeyDownCapture={(event) => {
        if (!editing || draft || dragging || event.altKey || event.repeat ||
            (event.target instanceof Element && event.target.closest('button, input, textarea'))) return;
        const modifier = event.ctrlKey || event.metaKey;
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
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={() => setInitialized(true)}
        nodesDraggable={!!editing && !editing.saving && !draft} nodeDragThreshold={4}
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
        onNodeClick={(_, node) => { if (!draft) onSelect(node.id); }}
        onNodeDoubleClick={(_, node) => rename(node)}
        onEdgeClick={(_, edge) => { if (!draft) onSelect(edge.id); }}
        onNodesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (!draft && selection?.type === 'select') onSelect(selection.id);
        }}
        onEdgesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (!draft && selection?.type === 'select') onSelect(selection.id);
        }}
        onPaneClick={(event) => {
          if (draft) return;
          onSelect(null);
          if (event.detail === 2) addFree({ x: event.clientX, y: event.clientY });
        }}>
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} color="#aeb9cf" />
        {draft && editing && <ViewportPortal><InlineEditor key={draft.base + ':' + (draft.node ?? 'draft')} draft={draft}
          saving={editing.saving} onSave={save} onCancel={cancel} /></ViewportPortal>}
      </ReactFlow>
      <div className="canvas-dock" aria-label="Canvas tools">
        {editing && <>
          <Button variant="ghost" size="sm" title="Add node (N)" onClick={quickAdd} disabled={!!draft || !!dragging || editing.saving}><Plus />Add node</Button>
          <span className="tool-divider" />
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
