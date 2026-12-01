import { Fragment, useCallback, useEffectEvent, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  Background, BackgroundVariant, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, ViewportPortal,
  useReactFlow, useViewport, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import { Check, Columns3, Layers2, Minus, Plus, Radio, Settings, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { diagramDiff, nodeSides, type Diagram, type DiagramNode, type NodeSide } from '../../../../packages/core/src/workspace.ts';
import type { Action } from '../../../../packages/core/src/workflow.ts';

const nodeWidth = 214;
const nodeHeight = 82;
const positions: Record<string, Point> = {
  producer: { x: 0, y: 0 }, api: { x: 280, y: 0 }, events: { x: 560, y: 0 },
  worker: { x: 280, y: 182 }, retry: { x: 560, y: 182 },
};
const compactPositions: Record<string, Point> = {
  producer: { x: 0, y: 0 }, api: { x: 258, y: 0 }, events: { x: 258, y: 138 },
  worker: { x: 0, y: 138 }, retry: { x: 0, y: 276 },
};
const ports: Record<NodeSide, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };
const routes: Record<string, [NodeSide, NodeSide]> = {
  publish: ['right', 'left'], enqueue: ['right', 'left'], consume: ['bottom', 'top'],
  'schedule-retry': ['right', 'left'], 'deliver-retry': ['bottom', 'bottom'],
};
const compactRoutes: Record<string, [NodeSide, NodeSide]> = {
  ...routes, enqueue: ['bottom', 'top'], consume: ['left', 'right'],
  'schedule-retry': ['bottom', 'top'], 'deliver-retry': ['left', 'left'],
};
const offsets: Record<NodeSide, Point> = {
  left: { x: -270, y: 0 }, right: { x: 270, y: 0 },
  top: { x: 0, y: -145 }, bottom: { x: 0, y: 145 },
};

type Point = { x: number; y: number };
type NodeUpdate = Omit<Extract<Action, {type: 'edit-node'}>, 'type' | 'target'>;
type Connection = NonNullable<NodeUpdate['connection']>;
type Draft = { base: string; location: Point; label: string; node?: string; connection?: Connection };
type GraphNode = Node<DiagramNode & {
  change: 'added' | 'changed' | ''; visiblePorts: NodeSide[];
  add?: (anchor: string, side: NodeSide) => void;
}, 'system'>;
const nodeTypes = { system: SystemNode };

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
  const automatic = compact ? compactPositions : positions;
  const columns = compact || model.direction === 'TB' ? 2 : 3;
  const locations = new Map<string, Point>();
  for (const node of model.nodes) {
    const pinned = model.overrides?.find(({ id, pinned }) => id === node.id && !!pinned);
    if (pinned?.x !== undefined && pinned.y !== undefined) locations.set(node.id, { x: pinned.x, y: pinned.y });
    else if (Object.hasOwn(automatic, node.id)) locations.set(node.id, automatic[node.id]);
  }

  for (const [index, node] of model.nodes.entries()) {
    if (locations.has(node.id)) continue;
    const hint = node.meta?.athenaPlacement;
    const anchor = hint && locations.get(hint.anchor);
    const grid = { x: (index % columns) * 270, y: Math.floor(index / columns) * 145 };
    locations.set(node.id, anchor && hint ? beside(anchor, hint.side, locations.values()) : openSlot(grid, offsets.bottom, locations.values()));
  }
  return locations;
}

function SystemNode({ data, selected }: NodeProps<GraphNode>) {
  const Icon = data.type === 'queue' ? Columns3 : data.type === 'external' ? Radio : data.id === 'worker' ? Settings : Layers2;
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
}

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
  version: string;
  showChanges: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  editing?: { base: string; saving: boolean; save: (change: NodeUpdate) => Promise<string | null>; propose: () => void };
};

export function DiagramCanvas(props: GraphProps) {
  return <ReactFlowProvider><Graph {...props} /></ReactFlowProvider>;
}

function Graph({ id, current, visible, version, showChanges, selected, onSelect, editing }: GraphProps) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [initialized, setInitialized] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const compact = size.width > 0 && size.width < 575;
  const { setViewport, zoomIn, zoomOut, flowToScreenPosition, screenToFlowPosition } = useReactFlow();
  const { x, y, zoom } = useViewport();
  const locations = layoutNodes(visible, compact);
  const points = Array.from(locations.values());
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
    const y = Math.max(56, Math.min(134, size.height * 0.22, size.height - diagramHeight * factor - 24));
    void setViewport({ x: Math.max(18, (size.width - diagramWidth * factor) / 2) - left * factor, y: y - top * factor, zoom: factor });
  }, [compact, size, setViewport, diagramWidth, diagramHeight, left, top]);

  const fitWhenOpening = useEffectEvent(fitViewport);
  useLayoutEffect(() => {
    if (initialized) fitWhenOpening();
  }, [initialized, size, version]);

  function reveal(location: Point) {
    const bounds = container.current?.getBoundingClientRect();
    if (!bounds) return;
    const screen = flowToScreenPosition(location);
    const inside = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(value, maximum));
    const dx = inside(screen.x, bounds.left + 28, bounds.right - 26 - nodeWidth * zoom) - screen.x;
    const dy = inside(screen.y, bounds.top + 56, bounds.bottom - 28 - nodeHeight * zoom) - screen.y;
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
      position: draft.node || draft.connection ? undefined : draft.location,
    });
    if (saved) {
      setDraft(null);
      onSelect(saved);
      container.current?.focus({ preventScroll: true });
    }
  }

  const edgeRoutes = compact ? compactRoutes : routes;
  const changes = showChanges ? diagramDiff(current, visible) : null;
  const edges: Edge[] = visible.edges.map((edge) => {
    const from = locations.get(edge.from)!;
    const to = locations.get(edge.to)!;
    const inferred: [NodeSide, NodeSide] = edge.from === edge.to ? ['right', 'bottom'] :
      Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x >= from.x ? ['right', 'left'] : ['left', 'right']) :
        (to.y >= from.y ? ['bottom', 'top'] : ['top', 'bottom']);
    const [sourceHandle, targetHandle] = Object.hasOwn(edgeRoutes, edge.id) && Object.hasOwn(positions, edge.from) &&
      Object.hasOwn(positions, edge.to) ? edgeRoutes[edge.id] : inferred;
    const added = changes?.edges.added.some(({ id }) => id === edge.id);
    const changed = changes?.edges.changed.some(({ id }) => id === edge.id);
    const focused = selected === edge.id;
    const color = focused || changed ? '#2359de' : added ? '#17834a' : '#262939';
    return {
      id: edge.id, source: edge.from, target: edge.to, sourceHandle, targetHandle,
      type: 'smoothstep', pathOptions: { borderRadius: 14, offset: edge.id === 'deliver-retry' ? 26 : 18 },
      style: { stroke: color, strokeWidth: focused ? 2.7 : 1.65, strokeDasharray: added ? '8 5' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
      ariaLabel: (visible.nodes.find(({ id }) => id === edge.from)?.text ?? edge.from) + ' to ' +
        (visible.nodes.find(({ id }) => id === edge.to)?.text ?? edge.to) + (edge.label ? ', ' + edge.label : ''),
    };
  });

  const nodes: GraphNode[] = visible.nodes.map((node) => ({
    id: node.id, type: 'system', position: locations.get(node.id)!,
    selected: selected === node.id, ariaLabel: node.text + ', ' + (node.meta?.description ?? node.type),
    data: {
      ...node, change: changes?.nodes.added.some(({ id }) => id === node.id) ? 'added' :
        changes?.nodes.changed.some(({ id }) => id === node.id) ? 'changed' : '',
      add: editing && !draft && !editing.saving ? addConnected : undefined,
      visiblePorts: edges.flatMap((edge) => [
        ...(edge.source === node.id ? [edge.sourceHandle as NodeSide] : []),
        ...(edge.target === node.id ? [edge.targetHandle as NodeSide] : []),
      ]),
    },
  }));

  return (
    <div className="diagram-canvas" id={id} aria-label="Diagram canvas" ref={container} tabIndex={0}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.repeat ||
            (event.target instanceof Element && event.target.closest('button, input, textarea'))) return;
        if (event.key.toLowerCase() === 'n' && editing) {
          event.preventDefault();
          if (selected && locations.has(selected)) addConnected(selected, visible.direction === 'TB' ? 'bottom' : 'right');
          else addFree();
        }
      }}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={() => setInitialized(true)}
        nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} minZoom={0.2} maxZoom={1.75} zoomOnDoubleClick={false}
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
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} color="#9aa4b3" />
        {draft && editing && <ViewportPortal><InlineEditor key={draft.base + ':' + (draft.node ?? 'draft')} draft={draft}
          saving={editing.saving} onSave={save} onCancel={cancel} /></ViewportPortal>}
      </ReactFlow>
      {editing && <div className="canvas-workbar">
        <Button variant="outline" size="sm" onClick={() => addFree()} disabled={!!draft || editing.saving}><Plus />Add node</Button>
        <span className="canvas-help">{selected && locations.has(selected) ? 'Use + to connect · double-click to rename' : 'Double-click to add · select a node to connect'}</span>
        <Button variant="ghost" size="sm" disabled={!!draft || editing.saving} onClick={editing.propose}>New proposal</Button>
      </div>}
      <div className="zoom-controls" aria-label="Canvas zoom">
        <Button aria-label="Zoom out" title="Zoom out" size="icon-sm" variant="ghost" onClick={() => void zoomOut({ duration: 140 })}><Minus /></Button>
        <Button aria-label="Reset zoom and position" title="Reset zoom and position" size="sm" variant="ghost" onClick={fitViewport}>{Math.round(zoom * 100)}%</Button>
        <Button aria-label="Zoom in" title="Zoom in" size="icon-sm" variant="ghost" onClick={() => void zoomIn({ duration: 140 })}><Plus /></Button>
      </div>
    </div>
  );
}
