import type { GraphSnapshot, Point } from '@knit-os/graph-vfs/types';

export type FocusTarget = { type: 'node' | 'group'; id: string };

export function focusedGraph(graph: GraphSnapshot, focus: FocusTarget | null): GraphSnapshot {
  if (!focus) return graph;
  const nodeIds = new Set<string>();
  let groups: GraphSnapshot['hyperedges'];

  if (focus.type === 'group') {
    const group = graph.hyperedges.find(candidate => candidate.id === focus.id);
    if (!group) return graph;
    for (const id of group.nodeIds) nodeIds.add(id);
    groups = [group];
  } else {
    if (!graph.nodes.some(node => node.id === focus.id)) return graph;
    nodeIds.add(focus.id);
    for (const edge of graph.edges) {
      if (edge.sourceId === focus.id) nodeIds.add(edge.targetId);
      if (edge.targetId === focus.id) nodeIds.add(edge.sourceId);
    }
    groups = graph.hyperedges.filter(group => group.nodeIds.includes(focus.id));
    for (const group of groups) for (const id of group.nodeIds) nodeIds.add(id);
  }

  return {
    nodes: graph.nodes.filter(node => nodeIds.has(node.id)),
    edges: graph.edges.filter(edge => nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId)),
    hyperedges: groups,
  };
}

export function graphPositions(graph: GraphSnapshot, drafts: ReadonlyMap<string, Point> = new Map()): Map<string, Point> {
  return new Map(graph.nodes.map((node, index) => [node.id, drafts.get(node.id) ?? node.position ?? {
    x: 64 + (index % 3) * 260,
    y: 100 + Math.floor(index / 3) * 126,
  }]));
}

export function groupPositions(groups: GraphSnapshot['hyperedges'], positions: ReadonlyMap<string, Point>): Map<string, Point> {
  const anchors = new Map<string, Point>();
  for (const group of groups) {
    const members = group.nodeIds.flatMap(id => {
      const position = positions.get(id);
      return position ? [position] : [];
    });
    if (!members.length) continue;
    const x = members.reduce((sum, position) => sum + position.x, 0) / members.length + 20;
    let y = Math.min(...members.map(position => position.y)) - 94;
    for (const anchor of [...anchors.values()].sort((a, b) => b.y - a.y)) {
      if (Math.abs(x - anchor.x) < 190 && Math.abs(y - anchor.y) < 58) y = anchor.y - 58;
    }
    anchors.set(group.id, { x, y });
  }
  return anchors;
}
