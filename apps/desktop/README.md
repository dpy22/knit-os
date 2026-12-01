# `@knit-os/desktop`

Browser shell for the KnitOS task desk and library. Tasks open by default. Use the global **⌘K / Ctrl+K** composer to select text sources and delegate a comparison. Each task shows its saved draft, evidence, and attempts. Vite and Tailwind CSS provide the development and build pipeline.

Start `pnpm dev` from the repository root to run the browser shell and its local daemon. Open **Library** for the existing React Flow canvas. It accepts file drops and `text/markdown` drops. Use **Import files** to choose documents through the operating system file picker.

Node checkboxes select group members. Use the right handle on a source node and the left handle on a target node to link them, or select two nodes and use **Link selected nodes in selection order**. A search result focuses the node, its directly linked neighbors, and its groups. The Groups list focuses a single group and its members.
