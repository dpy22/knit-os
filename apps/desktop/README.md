# `@knit-os/desktop`

Browser workspace for the KnitOS graph. React Flow renders documents, directed relationships, and overlapping groups. Vite and Tailwind CSS provide the development and build pipeline.

Start `pnpm dev` from the repository root to run the browser workspace and its local daemon. The canvas accepts file drops and `text/markdown` drops. Use **Import files** to choose documents through the operating system file picker.

Node checkboxes select group members. Use the right handle on a source node and the left handle on a target node to link them, or select two nodes and use **Link selected nodes in selection order**. A search result focuses the node, its directly linked neighbors, and its groups. The Groups list focuses a single group and its members.
