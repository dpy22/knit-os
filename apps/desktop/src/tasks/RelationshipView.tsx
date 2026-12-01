import { Background, BackgroundVariant, Position, ReactFlow } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { Task } from '@knit-os/kernel/types';

const box = { width: 185, height: 44 };

export default function RelationshipView({ task }: { task: Task }) {
  const run = task.runs.at(-1);
  const runId = run?.id ?? 'pending';
  const middle = (task.sources.length - 1) * 31;
  const nodes: Node[] = [
    { id: 'intent', data: { label: 'Task goal' }, position: { x: 0, y: middle }, type: 'input', className: 'relationship-intent' },
    { id: runId, data: { label: `Agent · ${run ? run.status : 'waiting'}` }, position: { x: 222, y: middle }, className: 'relationship-agent' },
    ...task.sources.map((source, index) => ({
      id: source.id, data: { label: source.title }, position: { x: 440, y: index * 62 }, type: 'output',
    })),
  ].map(node => ({ ...node, ...box, measured: box, sourcePosition: Position.Right, targetPosition: Position.Left }));
  const edges: Edge[] = [
    { id: 'spawn', source: 'intent', target: runId },
    ...task.sources.map(source => ({ id: source.id, source: runId, target: source.id })),
  ];

  return (
    <div className="task-relationship-view" role="region" aria-label="Task, agent attempt and source relationships">
      <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: '18px' }} minZoom={0.1}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} deleteKeyCode={null}>
        <Background variant={BackgroundVariant.Dots} color="#cbbcb0" gap={20} />
      </ReactFlow>
    </div>
  );
}
