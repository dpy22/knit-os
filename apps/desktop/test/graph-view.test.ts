import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GraphSnapshot } from '@knit-os/graph-vfs/types';
import { focusedGraph, graphPositions, groupPositions } from '../src/graph-view.ts';

const graph: GraphSnapshot = {
  nodes: ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, kind: 'note', title: id, metadata: {}, createdAt: 0, updatedAt: 0 })),
  edges: [
    { id: 'a-b', sourceId: 'a', targetId: 'b', relation: 'references' },
    { id: 'b-c', sourceId: 'b', targetId: 'c', relation: 'references' },
    { id: 'e-a', sourceId: 'e', targetId: 'a', relation: 'references' },
  ],
  hyperedges: [
    { id: 'group-1', label: 'First', nodeIds: ['a', 'd'], createdAt: 0 },
    { id: 'group-2', label: 'Overlap', nodeIds: ['d', 'c'], createdAt: 0 },
  ],
};

test('node focus includes direct edges and groups without following unrelated groups', () => {
  const view = focusedGraph(graph, { type: 'node', id: 'a' });
  assert.deepEqual(view.nodes.map(node => node.id), ['a', 'b', 'd', 'e']);
  assert.deepEqual(view.edges.map(edge => edge.id), ['a-b', 'e-a']);
  assert.deepEqual(view.hyperedges.map(group => group.id), ['group-1']);
  assert.equal(focusedGraph(graph, { type: 'node', id: 'removed' }), graph);
  assert.equal(focusedGraph(graph, null), graph);
});

test('group focus preserves original positions and overlap remains visible', () => {
  const group = focusedGraph(graph, { type: 'group', id: 'group-2' });
  assert.deepEqual(group.nodes.map(node => node.id), ['c', 'd']);
  assert.deepEqual(group.edges, []);
  const drafts = new Map([['a', { x: -15, y: 20 }]]);
  const positions = graphPositions(graph, drafts);
  assert.deepEqual(positions.get('a'), { x: -15, y: 20 });
  const shared = { ...graph.hyperedges[0], id: 'shared' };
  const anchors = groupPositions([graph.hyperedges[0], shared], positions);
  assert.equal(anchors.size, 2);
  assert.notDeepEqual(anchors.get(shared.id), anchors.get(graph.hyperedges[0].id));
});
