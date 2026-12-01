export const nodeKinds = ['file', 'note', 'web', 'intent', 'agent_process', 'gen_ui', 'tool_result'] as const;
export const edgeRelations = ['spawned', 'references', 'produced', 'depends_on', 'forked_from'] as const;

export const importLimits = {
  files: 24,
  fileBytes: 12 * 1024 * 1024,
  batchBytes: 24 * 1024 * 1024,
} as const;

export type NodeKind = typeof nodeKinds[number];
export type EdgeRelation = typeof edgeRelations[number];

export interface Point {
  x: number;
  y: number;
}

export interface NewNode {
  kind: NodeKind;
  title: string;
  summary?: string;
  contentRef?: string;
  metadata?: Record<string, unknown>;
  position?: Point;
}

export interface GraphNode extends NewNode {
  id: string;
  metadata: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
}

export type NodePatch = Partial<Omit<NewNode, 'summary' | 'contentRef' | 'position'>> & {
  summary?: string | null;
  contentRef?: string | null;
  position?: Point | null;
};

export interface NewEdge {
  sourceId: string;
  targetId: string;
  relation: EdgeRelation;
  weight?: number;
}

export interface GraphEdge extends NewEdge {
  id: string;
}

export type EdgePatch = Partial<Omit<NewEdge, 'weight'>> & { weight?: number | null };

export interface NewHyperedge {
  label: string;
  nodeIds: string[];
  color?: string;
}

export interface Hyperedge extends NewHyperedge {
  id: string;
  createdAt: number;
}

export type HyperedgePatch = Partial<Omit<NewHyperedge, 'color'>> & { color?: string | null };

export interface GraphSnapshot {
  nodes: GraphNode[];
  edges: GraphEdge[];
  hyperedges: Hyperedge[];
}

export interface ImportFile {
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}

export interface ImportResult {
  nodeIds: string[];
  hyperedgeId?: string;
}

export interface TextPreview {
  text: string | null;
  truncated: boolean;
}

export interface PositionChange {
  id: string;
  position: Point;
}
