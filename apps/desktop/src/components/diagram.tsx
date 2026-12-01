import { Fragment, useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Background, BackgroundVariant, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider,
  useReactFlow, useViewport, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import { Columns3, Layers2, Minus, Plus, Radio, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { diagramDiff, type Diagram, type DiagramNode } from '../../../../packages/core/src/workspace.ts';

const nodeWidth = 214;
const positions = {
  producer: { x: 0, y: 0 }, api: { x: 280, y: 0 }, events: { x: 560, y: 0 },
  worker: { x: 280, y: 182 }, retry: { x: 560, y: 182 },
};
const compactPositions = {
  producer: { x: 0, y: 0 }, api: { x: 258, y: 0 }, events: { x: 258, y: 138 },
  worker: { x: 0, y: 138 }, retry: { x: 0, y: 276 },
};

type Port = 'left' | 'right' | 'top' | 'bottom';
const ports: Record<Port, Position> = { left: Position.Left, right: Position.Right, top: Position.Top, bottom: Position.Bottom };
const routes: Record<string, [Port, Port]> = {
  publish: ['right', 'left'], enqueue: ['right', 'left'], consume: ['bottom', 'top'],
  'schedule-retry': ['right', 'left'], 'deliver-retry': ['bottom', 'bottom'],
};
const compactRoutes: Record<string, [Port, Port]> = {
  ...routes, enqueue: ['bottom', 'top'], consume: ['left', 'right'],
  'schedule-retry': ['bottom', 'top'], 'deliver-retry': ['left', 'left'],
};

type GraphNode = Node<DiagramNode & { change: 'added' | 'changed' | ''; visiblePorts: Port[] }, 'system'>;
const nodeTypes = { system: SystemNode };

function SystemNode({ data, selected }: NodeProps<GraphNode>) {
  const Icon = data.type === 'queue' ? Columns3 : data.type === 'external' ? Radio : data.id === 'worker' ? Settings : Layers2;

  return (
    <div className="system-node" data-change={data.change} data-selected={selected}>
      {Object.entries(ports).map(([port, position]) => (
        <Fragment key={port}>
          <Handle className="system-port" id={port} position={position} type="target" data-visible={data.visiblePorts.includes(port as Port)} />
          <Handle className="system-port" id={port} position={position} type="source" data-visible={false} />
        </Fragment>
      ))}
      <Icon className="system-icon" size={25} strokeWidth={1.8} aria-hidden="true" />
      <div className="system-label"><strong>{data.text}</strong><span>{data.meta?.description ?? data.type}</span></div>
    </div>
  );
}

type GraphProps = {
  id: string;
  current: Diagram;
  visible: Diagram;
  showChanges: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
};

export function DiagramCanvas(props: GraphProps) {
  return <ReactFlowProvider><Graph {...props} /></ReactFlowProvider>;
}

function Graph({ id, current, visible, showChanges, selected, onSelect }: GraphProps) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [initialized, setInitialized] = useState(false);
  const compact = size.width > 0 && size.width < 575;
  const { setViewport, zoomIn, zoomOut } = useReactFlow();
  const { zoom } = useViewport();

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const knownLayout = visible.nodes.every(({ id }) => Object.hasOwn(positions, id));
  const layout = compact ? compactPositions : positions;
  const columns = compact || visible.direction === 'TB' ? 2 : 3;
  const locations = visible.nodes.map(({ id }, index) => knownLayout ? layout[id as keyof typeof layout] : {
    x: (index % columns) * 270, y: Math.floor(index / columns) * 142,
  });
  const diagramWidth = Math.max(0, ...locations.map(({ x }) => x)) + nodeWidth;
  const diagramHeight = Math.max(0, ...locations.map(({ y }) => y)) + 106;

  const fitViewport = useCallback(() => {
    const inset = compact ? 66 : 56;
    if (size.width <= inset || size.height < 48) return;
    const zoom = Math.max(0.2, Math.min(1, (size.width - inset) / diagramWidth, (size.height - 55) / diagramHeight));
    const y = Math.max(18, Math.min(134, size.height * 0.181, size.height - diagramHeight * zoom - 24));
    void setViewport({ x: Math.max(18, (size.width - diagramWidth * zoom) / 2), y, zoom });
  }, [compact, size, setViewport, diagramWidth, diagramHeight]);

  useLayoutEffect(() => {
    if (initialized) fitViewport();
  }, [fitViewport, initialized]);

  const edgeRoutes = compact ? compactRoutes : routes;
  const changes = diagramDiff(current, visible);
  const edges: Edge[] = visible.edges.map((edge) => {
    const from = locations[visible.nodes.findIndex(({ id }) => id === edge.from)];
    const to = locations[visible.nodes.findIndex(({ id }) => id === edge.to)];
    const inferred: [Port, Port] = edge.from === edge.to ? ['right', 'bottom'] :
      Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x >= from.x ? ['right', 'left'] : ['left', 'right']) :
        (to.y >= from.y ? ['bottom', 'top'] : ['top', 'bottom']);
    const [sourceHandle, targetHandle] = (knownLayout && Object.hasOwn(edgeRoutes, edge.id) ? edgeRoutes[edge.id] : undefined) ?? inferred;
    const added = showChanges && changes.edges.added.some(({ id }) => id === edge.id);
    const changed = showChanges && changes.edges.changed.some(({ id }) => id === edge.id);
    const focused = selected === edge.id;
    const color = focused || changed ? '#2359de' : added ? '#17834a' : '#262939';
    return {
      id: edge.id, source: edge.from, target: edge.to, sourceHandle, targetHandle,
      type: 'smoothstep', pathOptions: { borderRadius: 14, offset: edge.id === 'deliver-retry' ? 26 : 18 },
      style: { stroke: color, strokeWidth: focused ? 2.7 : 1.65, strokeDasharray: added ? '8 5' : undefined },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
      ariaLabel: `${visible.nodes.find(({ id }) => id === edge.from)?.text} to ${visible.nodes.find(({ id }) => id === edge.to)?.text}${edge.label ? `, ${edge.label}` : ''}`,
    };
  });

  const nodes: GraphNode[] = visible.nodes.map((node, index) => ({
    id: node.id, type: 'system',
    position: locations[index],
    selected: selected === node.id,
    ariaLabel: `${node.text}, ${node.meta?.description ?? node.type}`,
    data: {
      ...node, change: showChanges && changes.nodes.added.some(({ id }) => id === node.id) ? 'added' :
        showChanges && changes.nodes.changed.some(({ id }) => id === node.id) ? 'changed' : '',
      visiblePorts: edges.flatMap((edge) => [
        ...(edge.source === node.id ? [edge.sourceHandle as Port] : []),
        ...(edge.target === node.id ? [edge.targetHandle as Port] : []),
      ]),
    },
  }));

  return (
    <div className="diagram-canvas" id={id} aria-label="Diagram canvas" ref={container}>
      <ReactFlow
        nodes={nodes} edges={edges} nodeTypes={nodeTypes} onInit={() => setInitialized(true)}
        nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} minZoom={0.2} maxZoom={1.75}
        onNodeClick={(_, node) => onSelect(node.id)} onEdgeClick={(_, edge) => onSelect(edge.id)}
        onNodesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (selection?.type === 'select') onSelect(selection.id);
        }}
        onEdgesChange={(changes) => {
          const selection = changes.find((change) => change.type === 'select' && change.selected);
          if (selection?.type === 'select') onSelect(selection.id);
        }}
        onPaneClick={() => onSelect(null)}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} color="#9aa4b3" />
      </ReactFlow>
      <div className="zoom-controls" aria-label="Canvas zoom">
        <Button aria-label="Zoom out" title="Zoom out" size="icon-sm" variant="ghost" onClick={() => void zoomOut({ duration: 140 })}><Minus /></Button>
        <Button aria-label="Reset zoom and position" title="Reset zoom and position" size="sm" variant="ghost" onClick={fitViewport}>{Math.round(zoom * 100)}%</Button>
        <Button aria-label="Zoom in" title="Zoom in" size="icon-sm" variant="ghost" onClick={() => void zoomIn({ duration: 140 })}><Plus /></Button>
      </div>
    </div>
  );
}
