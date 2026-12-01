# `@knit-os/graph-vfs`

SQLite storage for graph nodes, directed edges, hyperedges, and imported file copies. The package exports the synchronous `GraphStore` for the Node daemon and shared graph types for the client.

Graph snapshots take a consistent read across the node, edge, and hyperedge tables. Bulk imports, position updates, and changes to group membership use transactions. Nodes can belong to multiple groups. Deleting a node removes its local copy and incident relationships, and removes groups that now have fewer than two members.

Week 1 search matches substrings in node titles, summaries, and recognized UTF-8 document bodies. See the architecture for planned indexes and context paging.
