import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import {
  Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow,
  useNodesInitialized, useReactFlow,
} from '@xyflow/react';
import type { Connection, Edge, Node, NodeChangeset, NodeProps, NodeTypes } from '@xyflow/react';
import type { GraphNode, GraphSnapshot, Hyperedge, Point, PositionChange } from '@knit-os/graph-vfs/types';
import { graphPositions, groupPositions } from './graph-view.ts';

export type Entity = { type: 'node' | 'edge' | 'group'; id: string };
export type FitRequest = { ids?: string[] };

type FileNodeData = {
  document: GraphNode;
  marked: boolean;
  open: (entity: Entity) => void;
  toggle: (id: string) => void;
};
type GroupNodeData = { group: Hyperedge; open: (entity: Entity) => void };
type FileNode = Node<FileNodeData, 'document'>;
type GroupNode = Node<GroupNodeData, 'group'>;
type CanvasNode = FileNode | GroupNode;

function DocumentCard({ id, data }: NodeProps<FileNode>) {
  const { document, marked, open, toggle } = data;
  const kind = document.kind === 'note' ? 'Markdown note' : document.kind === 'file' ? 'File' : document.kind.replaceAll('_', ' ');
  return (
    <div className={`document-card${marked ? ' document-card-marked' : ''}`}>
      <Handle type="target" position={Position.Left} id="in" className="relation-handle" />
      <Handle type="source" position={Position.Right} id="out" className="relation-handle" />
      <Handle type="target" position={Position.Top} id="member" isConnectable={false} className="membership-handle" />
      <div className="document-card-row">
        <span className="document-glyph" aria-hidden="true" />
        <div className="document-card-text">
          <button
            className="document-title nodrag nopan"
            aria-label={`Inspect ${document.title}`}
            title={document.title}
            onClick={event => { event.stopPropagation(); open({ type: 'node', id }); }}
          >
            {document.title}
          </button>
          <span>{kind}</span>
        </div>
        <input
          type="checkbox"
          checked={marked}
          aria-label={`Select ${document.title} for grouping`}
          className="nodrag nopan node-checkbox"
          onClick={event => event.stopPropagation()}
          onChange={() => toggle(id)}
        />
      </div>
    </div>
  );
}

function GroupCard({ data }: NodeProps<GroupNode>) {
  return (
    <div className="group-card">
      <Handle type="source" position={Position.Bottom} id="members" isConnectable={false} className="membership-handle" />
      <span className="group-glyph" aria-hidden="true" />
      <button
        className="group-title nodrag nopan"
        aria-label={`Inspect group ${data.group.label}`}
        title={data.group.label}
        onClick={event => { event.stopPropagation(); data.open({ type: 'group', id: data.group.id }); }}
      >
        {data.group.label}
      </button>
      <span className="group-member-count">{data.group.nodeIds.length}</span>
    </div>
  );
}

const nodeTypes = { document: DocumentCard, group: GroupCard } satisfies NodeTypes;
const emptyGraph: GraphSnapshot = { nodes: [], edges: [], hyperedges: [] };
const fitOptions = { padding: '28px', maxZoom: 1.18 } as const;

interface CanvasProps {
  graph: GraphSnapshot | null;
  visible: GraphSnapshot | null;
  marked: ReadonlySet<string>;
  inspection: Entity | null;
  fit: FitRequest;
  ready: boolean;
  open: (entity: Entity) => void;
  toggle: (id: string) => void;
  connect: (from: string, to: string) => void;
  move: (changes: PositionChange[]) => Promise<unknown>;
  drop: (files: File[], position: Point) => void;
}

function canDrop(event: DragEvent<HTMLElement>) {
  return event.dataTransfer.types.includes('Files') || event.dataTransfer.types.includes('text/markdown');
}

export function Canvas({ graph, visible, marked, inspection, fit, ready, open, toggle, connect, move, drop }: CanvasProps) {
  const { screenToFlowPosition, fitView } = useReactFlow<CanvasNode, Edge>();
  const initialized = useNodesInitialized();
  const appliedFit = useRef<FitRequest | null>(null);
  const dragDepth = useRef(0);
  const [dropActive, setDropActive] = useState(false);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, Point>>(new Map());
  const [measurements, setMeasurements] = useState<ReadonlyMap<string, { width: number; height: number }>>(new Map());
  const positions = useMemo(() => graphPositions(graph ?? emptyGraph, drafts), [graph, drafts]);
  const anchors = useMemo(() => groupPositions(graph?.hyperedges ?? [], positions), [graph, positions]);
  const shown = visible ?? emptyGraph;

  const nodes = useMemo<CanvasNode[]>(() => {
    const documents: FileNode[] = shown.nodes.map(document => ({
      id: document.id, type: 'document', position: positions.get(document.id) ?? { x: 0, y: 0 },
      measured: measurements.get(document.id),
      selected: inspection?.type === 'node' && inspection.id === document.id,
      ariaLabel: document.title,
      data: { document, marked: marked.has(document.id), open, toggle },
    }));
    const groups: GroupNode[] = shown.hyperedges.flatMap(group => {
      const position = anchors.get(group.id);
      if (!position) return [];
      return [{
        id: `group:${group.id}`, type: 'group', position, draggable: false, connectable: false,
        measured: measurements.get(`group:${group.id}`),
        selected: inspection?.type === 'group' && inspection.id === group.id,
        ariaLabel: `Group ${group.label}`,
        data: { group, open },
      }];
    });
    return [...groups, ...documents];
  }, [shown, positions, anchors, measurements, marked, inspection, open, toggle]);

  const edges = useMemo<Edge[]>(() => [
    ...shown.edges.map(edge => ({
      id: edge.id, type: 'smoothstep', source: edge.sourceId, sourceHandle: 'out', target: edge.targetId, targetHandle: 'in',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#785748' },
      label: edge.relation.replaceAll('_', ' '), selected: inspection?.type === 'edge' && inspection.id === edge.id,
      className: 'graph-relationship',
    })),
    ...shown.hyperedges.flatMap(group => group.nodeIds.map(nodeId => ({
      id: `member:${group.id}:${nodeId}`, source: `group:${group.id}`, sourceHandle: 'members',
      target: nodeId, targetHandle: 'member', className: 'graph-membership', selectable: false, focusable: false,
    }))),
  ], [shown, inspection]);

  useEffect(() => {
    if (!initialized || appliedFit.current === fit) return;
    const frame = requestAnimationFrame(() => {
      appliedFit.current = fit;
      void fitView({ ...fitOptions, nodes: fit.ids?.map(id => ({ id })) });
    });
    return () => cancelAnimationFrame(frame);
  }, [fit, fitView, initialized]);

  function saveMoves(changes: PositionChange[]) {
    if (!changes.length) return;
    void move(changes).finally(() => setDrafts(current => {
      const next = new Map(current);
      for (const { id, position } of changes) {
        const draft = next.get(id);
        if (draft?.x === position.x && draft.y === position.y) next.delete(id);
      }
      return next;
    }));
  }

  function handleNodeChanges(changes: NodeChangeset<CanvasNode>) {
    const sizeChanges = changes.getByType('dimensions');
    if (sizeChanges.length) setMeasurements(current => {
      const next = new Map(current);
      let changed = false;
      for (const { id, dimensions } of sizeChanges) {
        const previous = current.get(id);
        if (dimensions && (previous?.width !== dimensions.width || previous?.height !== dimensions.height)) {
          next.set(id, dimensions);
          changed = true;
        }
      }
      return changed ? next : current;
    });
    const positions = changes.getByType('position').flatMap(change => change.position && !change.id.startsWith('group:')
      ? [{ id: change.id, position: change.position, dragging: change.dragging }]
      : []);
    if (!positions.length) return;
    setDrafts(current => {
      const next = new Map(current);
      for (const { id, position } of positions) next.set(id, position);
      return next;
    });
    saveMoves(positions.filter(change => !change.dragging).map(({ id, position }) => ({ id, position })));
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    if (!canDrop(event)) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    if (!ready) return;
    const files = Array.from(event.dataTransfer.files);
    const markdown = event.dataTransfer.getData('text/markdown');
    if (!files.length && markdown) files.push(new File([markdown], 'Dropped note.md', { type: 'text/markdown' }));
    if (files.length) drop(files, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  }

  const validConnection = (connection: Connection | Edge) => connection.source !== connection.target
    && connection.sourceHandle === 'out' && connection.targetHandle === 'in'
    && !shown.edges.some(edge => edge.sourceId === connection.source && edge.targetId === connection.target && edge.relation === 'references');

  return (
    <div
      className="canvas-viewport"
      id="graph-canvas"
      role="region"
      aria-label="Graph canvas"
      onDragEnter={event => {
        if (!canDrop(event)) return;
        event.preventDefault();
        dragDepth.current += 1;
        setDropActive(true);
      }}
      onDragOver={event => {
        if (!canDrop(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = ready ? 'copy' : 'none';
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) setDropActive(false);
      }}
      onDrop={handleDrop}
    >
      <ReactFlow<CanvasNode, Edge>
        nodes={nodes} edges={edges} nodeTypes={nodeTypes}
        onNodesChange={handleNodeChanges}
        onNodeClick={(_event, node) => node.type === 'group'
          ? open({ type: 'group', id: node.data.group.id })
          : open({ type: 'node', id: node.id })}
        onEdgeClick={(_event, edge) => { if (!edge.id.startsWith('member:')) open({ type: 'edge', id: edge.id }); }}
        onConnect={({ source, target }) => connect(source, target)}
        isValidConnection={validConnection}
        elevateEdgesOnSelect={false}
        minZoom={0.15} maxZoom={2.2}
        deleteKeyCode={null}
        aria-label="Interactive graph workspace"
      >
        <Background variant={BackgroundVariant.Dots} gap={23} size={1.15} color="#cbbcb0" />
        <Controls showInteractive={false} fitViewOptions={fitOptions} />
      </ReactFlow>
      {!dropActive && !shown.nodes.length && (
        <div className="canvas-empty">
          <div className="empty-glyph" aria-hidden="true"><span /><span /><span /></div>
          <h2>{ready ? 'Drop files onto the canvas' : 'Local workspace'}</h2>
          <p>{ready ? 'Markdown and other files become nodes. Files dropped together form a group.' : 'The graph appears when the local service is ready.'}</p>
        </div>
      )}
      {dropActive && <div className="drop-overlay"><strong>{ready ? 'Drop to import into this workspace' : 'The local workspace is unavailable'}</strong></div>}
    </div>
  );
}
