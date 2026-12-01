export const schemaVersion = 1;

export const schema = `
  CREATE TABLE graph_nodes (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('file', 'note', 'web', 'intent', 'agent_process', 'gen_ui', 'tool_result')),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    summary TEXT,
    content_ref TEXT,
    metadata TEXT NOT NULL CHECK (json_valid(metadata) AND json_type(metadata) = 'object'),
    x REAL,
    y REAL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    CHECK ((x IS NULL) = (y IS NULL))
  ) STRICT;

  CREATE TABLE node_files (
    node_id TEXT PRIMARY KEY NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
    bytes BLOB NOT NULL,
    body_text TEXT
  ) STRICT;

  CREATE TABLE graph_edges (
    id TEXT PRIMARY KEY NOT NULL,
    source_id TEXT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
    target_id TEXT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
    relation TEXT NOT NULL CHECK (relation IN ('spawned', 'references', 'produced', 'depends_on', 'forked_from')),
    weight REAL,
    CHECK (source_id <> target_id),
    UNIQUE (source_id, target_id, relation)
  ) STRICT;

  CREATE INDEX graph_edges_target ON graph_edges(target_id);

  CREATE TABLE hyperedges (
    id TEXT PRIMARY KEY NOT NULL,
    label TEXT NOT NULL CHECK (length(trim(label)) > 0),
    color TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE hyperedge_nodes (
    hyperedge_id TEXT NOT NULL REFERENCES hyperedges(id) ON DELETE CASCADE,
    node_id TEXT NOT NULL REFERENCES graph_nodes(id) ON DELETE CASCADE,
    ordinal INTEGER NOT NULL,
    PRIMARY KEY (hyperedge_id, node_id)
  ) STRICT;

  CREATE INDEX hyperedge_nodes_node ON hyperedge_nodes(node_id);
`;
