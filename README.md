# KnitOS

> **A user-space AI operating system for delegated work.**

KnitOS is a concept operating system for human–AI collaboration. A saved task holds a goal, selected sources, execution checkpoints, and a draft that you can inspect and correct. The task list shows which work is running, paused, or ready for you. Relationship views are available from the task and from the library.

**Project status.** Week 2 adds resumable source comparisons, a local sample, and an optional OpenAI provider. The library supports the Week 1 file canvas, search, and groups.

[Explore the project website](https://dpy22.github.io/knit-os/).

## Run the local workspace

Use Node.js 22.18 or newer and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open [the development workspace](http://127.0.0.1:5173/). Use **Run sample comparison** to try the workflow with synthetic data. Press **⌘K** or **Ctrl+K** to create a task with your own selected text or Markdown files. Open any cited cell to check the source line. Save a correction and use **Continue task**, or **Fork** to compare a different goal against the same excerpts.

The local demo compares labeled fields deterministically. Choose **Library** for file import, groups, graph search, and direct handoff of selected files into a task. The daemon saves tasks, excerpts, and the file library in `.knitos/workspace.sqlite` by default. Set `KNITOS_DB_PATH` to use a different local database.

For optional model execution, set `KNITOS_OPENAI_API_KEY` in the daemon’s environment. `KNITOS_OPENAI_MODEL` sets the starting model, with `gpt-5-mini` as the default. OpenAI tasks display the destination, exact text, and output-token limit before each authorized request. See the [Week 2 walkthrough](./docs/WEEK2_ACCEPTANCE.md) for the review and interruption checks.

Run `pnpm test` for graph, task, and HTTP tests. To run the production build locally, use `pnpm build` and `pnpm start`, then open [the local workspace](http://127.0.0.1:4317/).

## System design

Tasks and their source excerpts outlive individual agent attempts. The local service reads the selected excerpts from Graph VFS and saves the task and its checkpoints in SQLite. The kernel checks the source citations before opening a draft. Users can review and revise that draft directly.

```mermaid
flowchart TB
  UI[Task desk and graph library<br/>apps/desktop] --> Daemon[Local Node service<br/>apps/daemon]
  Daemon --> VFS[Graph & Hypergraph VFS<br/>packages/graph-vfs]
  Daemon --> Kernel[Task Kernel and Scheduler<br/>packages/kernel]
  Kernel --> Approval[Task-specific approval] --> Model[OpenAI Responses API]
```

## Project Structure

```text
knit-os/
├── apps/
│   ├── desktop/          # Task desk, comparison review, and graph library
│   └── daemon/           # Loopback Node service for tasks and the library
├── packages/
│   ├── kernel/           # Durable tasks, agent scheduler, evidence checks, and providers
│   ├── graph-vfs/        # SQLite graph, hyperedges, and local file storage
│   ├── mcp-bus/          # Design notes for the MCP tool router and permission guard
│   ├── gen-ui/           # Design notes for declarative generative UI
│   └── snapshot/         # Design notes for workspace snapshots and rollback
└── docs/
    ├── VISION_AND_IDEAS.md  # Full product vision, landscape analysis & positioning (ZH)
    ├── ARCHITECTURE.md      # Technical architecture, schemas & stack choices
    └── MVP_ROADMAP.md       # 4-week v0.1 MVP implementation plan
```

## Security and Privacy

The workspace database stays local by default. OpenAI receives only the task inputs shown in the request preview after the user authorizes that request. Public examples use synthetic data. The roadmap extends task-scoped authorization to external tools and managed file writes.

## Roadmap

- [x] **Phase 0 — Concept & Architecture**: Define OS primitives, graph/hypergraph data model, and monorepo skeleton.
- [ ] **Phase 1 — v0.1 MVP (Interactive Concept OS)**:
  - [x] Local graph canvas with file import, node relationships, hyperedges, and search
  - [x] Task desk, keyboard composer, durable agent attempts, and OpenAI approval
  - [x] Basic Graph VFS backed by local SQLite
  - [ ] Generative UI card rendering for task workflows
  - [x] Local sample comparison with reviewable evidence and zero API keys
- [ ] **Phase 2 — v0.2 Real Tools & Safety**: Full MCP server integration, capability permission prompts, and action rollback.
- [ ] **Phase 3 — v0.3 Multi-Agent & Local Models**: Hybrid local (Ollama/vLLM) + cloud model routing, process `fork`/`merge`, and trace replay.

## Inspiration & Related Work

KnitOS builds upon and complements ideas from the open-source AI systems community:

- [AIOS (Rutgers)](https://github.com/agiresearch/AIOS) — LLM Agent Operating System architecture for scheduling and context switching
- [Letta (formerly MemGPT)](https://github.com/letta-ai/letta) — Virtual context management and stateful agent memory
- [Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) — Open standard for connecting models to tools and data
- [E2B](https://github.com/e2b-dev/e2b) — Open-source isolated sandbox environments for AI agents
- [OpenFang](https://github.com/rightnow-ai/openfang) — Open-source Agent OS runtime in Rust

## License

MIT License. See [LICENSE](./LICENSE) for details.
