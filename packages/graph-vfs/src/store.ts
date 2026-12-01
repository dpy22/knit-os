import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { schema, schemaVersion } from './schema.ts';
import { importLimits } from './types.ts';
import type {
  EdgePatch, GraphEdge, GraphNode, GraphSnapshot, Hyperedge, HyperedgePatch,
  ImportFile, ImportResult, NewEdge, NewHyperedge, NewNode, NodePatch, Point, PositionChange, TextPreview,
} from './types.ts';

type ErrorCode = 'invalid' | 'not_found' | 'conflict' | 'too_large';

export class GraphError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'GraphError';
    this.code = code;
  }
}

type NodeRow = {
  id: string;
  kind: GraphNode['kind'];
  title: string;
  summary: string | null;
  content_ref: string | null;
  metadata: string;
  x: number | null;
  y: number | null;
  created_at: number;
  updated_at: number;
};

type EdgeRow = {
  id: string;
  source_id: string;
  target_id: string;
  relation: GraphEdge['relation'];
  weight: number | null;
};

type HyperedgeRow = { id: string; label: string; color: string | null; created_at: number };
type MemberRow = { hyperedge_id: string; node_id: string };

function toNode(row: NodeRow): GraphNode {
  return {
    id: row.id, kind: row.kind, title: row.title,
    summary: row.summary ?? undefined, contentRef: row.content_ref ?? undefined,
    metadata: JSON.parse(row.metadata) as GraphNode['metadata'],
    position: row.x === null || row.y === null ? undefined : { x: row.x, y: row.y },
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function toEdge(row: EdgeRow): GraphEdge {
  return { id: row.id, sourceId: row.source_id, targetId: row.target_id, relation: row.relation, weight: row.weight ?? undefined };
}

function toHyperedge(row: HyperedgeRow, nodeIds: string[]): Hyperedge {
  return { id: row.id, label: row.label, color: row.color ?? undefined, nodeIds, createdAt: row.created_at };
}

function label(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) throw new GraphError('invalid', `${field} must be 1 to 200 characters.`);
  return trimmed;
}

function localName(name: string): string {
  const base = name.split(/[\\/]/u).at(-1)?.replace(/[\u0000-\u001f\u007f]/gu, '').trim();
  return base?.slice(0, 200) || 'Untitled file';
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

function textContent(file: ImportFile, name: string): string | null {
  if (!file.mediaType.startsWith('text/') && !/\.(?:md|markdown|txt|csv|json|ya?ml|log)$/iu.test(name)) return null;
  try {
    const text = utf8.decode(file.bytes);
    return text.includes('\u0000') ? null : text;
  } catch {
    return null;
  }
}

export class GraphStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path, { enableForeignKeyConstraints: true });
    try {
      this.#db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
      this.#transaction(() => {
        const version = this.#db.prepare('PRAGMA user_version').get()?.user_version;
        if (version === schemaVersion) return;
        if (version !== 0) throw new Error('Unsupported graph database schema version.');
        this.#db.exec(schema);
        this.#db.exec(`PRAGMA user_version = ${schemaVersion}`);
      });
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  close(): void {
    this.#db.close();
  }

  #transaction<T>(run: () => T, write = true): T {
    this.#db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = run();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      this.#db.exec('ROLLBACK');
      throw error;
    }
  }

  graph(): GraphSnapshot {
    return this.#transaction(() => {
      const nodes = this.#db.prepare('SELECT * FROM graph_nodes ORDER BY created_at, rowid').all() as NodeRow[];
      const edges = this.#db.prepare('SELECT * FROM graph_edges ORDER BY rowid').all() as EdgeRow[];
      const groups = this.#db.prepare('SELECT * FROM hyperedges ORDER BY created_at, rowid').all() as HyperedgeRow[];
      const members = this.#db.prepare('SELECT hyperedge_id, node_id FROM hyperedge_nodes ORDER BY ordinal').all() as MemberRow[];
      const byGroup = new Map<string, string[]>();
      for (const { hyperedge_id, node_id } of members) {
        const nodeIds = byGroup.get(hyperedge_id) ?? [];
        nodeIds.push(node_id);
        byGroup.set(hyperedge_id, nodeIds);
      }
      return { nodes: nodes.map(toNode), edges: edges.map(toEdge), hyperedges: groups.map(row => toHyperedge(row, byGroup.get(row.id) ?? [])) };
    }, false);
  }

  getNode(id: string): GraphNode {
    const row = this.#db.prepare('SELECT * FROM graph_nodes WHERE id = ?').get(id) as NodeRow | undefined;
    if (!row) throw new GraphError('not_found', 'Node not found.');
    return toNode(row);
  }

  #insertNode(input: NewNode, id = randomUUID()): GraphNode {
    const now = Date.now();
    const row = this.#db.prepare(`
      INSERT INTO graph_nodes (id, kind, title, summary, content_ref, metadata, x, y, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *
    `).get(id, input.kind, label(input.title, 'Title'), input.summary ?? null, input.contentRef ?? null,
      JSON.stringify(input.metadata ?? {}), input.position?.x ?? null, input.position?.y ?? null, now, now) as NodeRow;
    return toNode(row);
  }

  createNode(input: NewNode): GraphNode {
    return this.#insertNode(input);
  }

  updateNode(id: string, patch: NodePatch): GraphNode {
    return this.#transaction(() => {
      const previous = this.getNode(id);
      const node = { ...previous, ...patch };
      const row = this.#db.prepare(`
        UPDATE graph_nodes SET kind = ?, title = ?, summary = ?, content_ref = ?, metadata = ?, x = ?, y = ?, updated_at = ?
        WHERE id = ? RETURNING *
      `).get(node.kind, label(node.title, 'Title'), node.summary ?? null, node.contentRef ?? null,
        JSON.stringify(node.metadata), node.position?.x ?? null, node.position?.y ?? null, Date.now(), id) as NodeRow;
      return toNode(row);
    });
  }

  moveNodes(changes: PositionChange[]): void {
    this.#transaction(() => {
      const update = this.#db.prepare('UPDATE graph_nodes SET x = ?, y = ?, updated_at = ? WHERE id = ?');
      const now = Date.now();
      for (const { id, position } of changes) {
        if (!update.run(position.x, position.y, now, id).changes) throw new GraphError('not_found', 'Node not found.');
      }
    });
  }

  deleteNode(id: string): void {
    this.#transaction(() => {
      if (!this.#db.prepare('DELETE FROM graph_nodes WHERE id = ?').run(id).changes) {
        throw new GraphError('not_found', 'Node not found.');
      }
      this.#db.exec(`
        DELETE FROM hyperedges WHERE (
          SELECT count(*) FROM hyperedge_nodes WHERE hyperedge_id = hyperedges.id
        ) < 2
      `);
    });
  }

  getEdge(id: string): GraphEdge {
    const row = this.#db.prepare('SELECT * FROM graph_edges WHERE id = ?').get(id) as EdgeRow | undefined;
    if (!row) throw new GraphError('not_found', 'Edge not found.');
    return toEdge(row);
  }

  #checkEdge(edge: NewEdge, id: string): void {
    if (edge.sourceId === edge.targetId) throw new GraphError('invalid', 'An edge needs two different nodes.');
    this.getNode(edge.sourceId);
    this.getNode(edge.targetId);
    const duplicate = this.#db.prepare(`
      SELECT id FROM graph_edges WHERE source_id = ? AND target_id = ? AND relation = ? AND id <> ?
    `).get(edge.sourceId, edge.targetId, edge.relation, id);
    if (duplicate) throw new GraphError('conflict', 'These nodes already have this relationship.');
  }

  createEdge(input: NewEdge): GraphEdge {
    return this.#transaction(() => {
      const id = randomUUID();
      this.#checkEdge(input, id);
      const row = this.#db.prepare(`
        INSERT INTO graph_edges (id, source_id, target_id, relation, weight) VALUES (?, ?, ?, ?, ?) RETURNING *
      `).get(id, input.sourceId, input.targetId, input.relation, input.weight ?? null) as EdgeRow;
      return toEdge(row);
    });
  }

  updateEdge(id: string, patch: EdgePatch): GraphEdge {
    return this.#transaction(() => {
      const edge = { ...this.getEdge(id), ...patch };
      this.#checkEdge({ ...edge, weight: edge.weight ?? undefined }, id);
      const row = this.#db.prepare(`
        UPDATE graph_edges SET source_id = ?, target_id = ?, relation = ?, weight = ? WHERE id = ? RETURNING *
      `).get(edge.sourceId, edge.targetId, edge.relation, edge.weight ?? null, id) as EdgeRow;
      return toEdge(row);
    });
  }

  deleteEdge(id: string): void {
    if (!this.#db.prepare('DELETE FROM graph_edges WHERE id = ?').run(id).changes) {
      throw new GraphError('not_found', 'Edge not found.');
    }
  }

  #selectHyperedge(id: string): Hyperedge {
    const row = this.#db.prepare('SELECT * FROM hyperedges WHERE id = ?').get(id) as HyperedgeRow | undefined;
    if (!row) throw new GraphError('not_found', 'Group not found.');
    const members = this.#db.prepare(`
      SELECT hyperedge_id, node_id FROM hyperedge_nodes WHERE hyperedge_id = ? ORDER BY ordinal
    `).all(id) as MemberRow[];
    return toHyperedge(row, members.map(member => member.node_id));
  }

  getHyperedge(id: string): Hyperedge {
    return this.#transaction(() => this.#selectHyperedge(id), false);
  }

  #setMembers(id: string, nodeIds: string[]): void {
    if (nodeIds.length < 2 || new Set(nodeIds).size !== nodeIds.length) {
      throw new GraphError('invalid', 'A group needs at least two distinct nodes.');
    }
    this.#db.prepare('DELETE FROM hyperedge_nodes WHERE hyperedge_id = ?').run(id);
    const insert = this.#db.prepare('INSERT INTO hyperedge_nodes (hyperedge_id, node_id, ordinal) VALUES (?, ?, ?)');
    for (const [ordinal, nodeId] of nodeIds.entries()) {
      this.getNode(nodeId);
      insert.run(id, nodeId, ordinal);
    }
  }

  #insertHyperedge(input: NewHyperedge): Hyperedge {
    const row = this.#db.prepare('INSERT INTO hyperedges (id, label, color, created_at) VALUES (?, ?, ?, ?) RETURNING *')
      .get(randomUUID(), label(input.label, 'Group name'), input.color ?? null, Date.now()) as HyperedgeRow;
    this.#setMembers(row.id, input.nodeIds);
    return toHyperedge(row, [...input.nodeIds]);
  }

  createHyperedge(input: NewHyperedge): Hyperedge {
    return this.#transaction(() => this.#insertHyperedge(input));
  }

  updateHyperedge(id: string, patch: HyperedgePatch): Hyperedge {
    return this.#transaction(() => {
      const group = { ...this.#selectHyperedge(id), ...patch };
      const row = this.#db.prepare('UPDATE hyperedges SET label = ?, color = ? WHERE id = ? RETURNING *')
        .get(label(group.label, 'Group name'), group.color ?? null, id) as HyperedgeRow;
      if (patch.nodeIds) this.#setMembers(id, patch.nodeIds);
      return toHyperedge(row, [...group.nodeIds]);
    });
  }

  deleteHyperedge(id: string): void {
    if (!this.#db.prepare('DELETE FROM hyperedges WHERE id = ?').run(id).changes) {
      throw new GraphError('not_found', 'Group not found.');
    }
  }

  importFiles(files: ImportFile[], origin: Point): ImportResult {
    if (!files.length) throw new GraphError('invalid', 'Choose at least one file.');
    if (files.length > importLimits.files || files.some(file => file.bytes.byteLength > importLimits.fileBytes)
      || files.reduce((size, file) => size + file.bytes.byteLength, 0) > importLimits.batchBytes) {
      throw new GraphError('too_large', 'This import exceeds the file or batch limit.');
    }
    return this.#transaction(() => {
      const insertContent = this.#db.prepare('INSERT INTO node_files (node_id, bytes, body_text) VALUES (?, ?, ?)');
      const nodes = files.map((file, index) => {
        const id = randomUUID();
        const name = localName(file.name);
        const kind = /\.(md|markdown)$/iu.test(name) || file.mediaType === 'text/markdown' ? 'note' : 'file';
        const position = { x: origin.x + (index % 3) * 260, y: origin.y + Math.floor(index / 3) * 126 };
        const node = this.#insertNode({
          kind, title: name, contentRef: `knit:local/${id}`, position,
          metadata: { name, size: file.bytes.byteLength, mediaType: file.mediaType },
        }, id);
        insertContent.run(id, file.bytes, textContent(file, name));
        return node;
      });
      const nodeIds = nodes.map(node => node.id);
      const group = nodeIds.length > 1 ? this.#insertHyperedge({ label: 'Imported together', nodeIds }) : undefined;
      return { nodeIds, hyperedgeId: group?.id };
    });
  }

  readBytes(id: string): Uint8Array | null {
    this.getNode(id);
    const row = this.#db.prepare('SELECT bytes FROM node_files WHERE node_id = ?').get(id);
    return (row?.bytes as Uint8Array | undefined) ?? null;
  }

  previewText(id: string): TextPreview {
    this.getNode(id);
    const row = this.#db.prepare(`
      SELECT substr(body_text, 1, 16000) AS text, length(body_text) > 16000 AS truncated FROM node_files WHERE node_id = ?
    `).get(id);
    return { text: (row?.text as string | undefined) ?? null, truncated: Boolean(row?.truncated) };
  }

  search(query: string): GraphNode[] {
    const term = query.trim();
    if (!term) return [];
    const rows = this.#db.prepare(`
      SELECT n.* FROM graph_nodes AS n LEFT JOIN node_files AS f ON f.node_id = n.id
      WHERE instr(lower(n.title), lower(?1)) > 0
         OR instr(lower(n.summary), lower(?1)) > 0
         OR instr(lower(f.body_text), lower(?1)) > 0
      ORDER BY (instr(lower(n.title), lower(?1)) > 0) DESC, n.updated_at DESC, n.rowid DESC LIMIT 50
    `).all(term) as NodeRow[];
    return rows.map(toNode);
  }
}
