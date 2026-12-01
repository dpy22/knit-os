# KnitOS

> **The Graph-Native AI Operating System.**

KnitOS is a concept operating system for human–AI collaboration. Its user-space design brings together a graph workspace, agent process management, task context, tool permissions, and recoverable state. The graph canvas is the main interface to these system functions.

**Project status.** This repository contains the architecture, roadmap, and workspace skeleton. The first runnable prototype is planned as a web application in v0.1.

[Explore the project website](https://dpy22.github.io/knit-os/).

- **Graph VFS (No More Folders)**: Files, notes, web pages, code snippets, and agent outputs live as nodes in a semantic graph—grouped dynamically by **hyperedges** (task contexts) instead of rigid directory trees.
- **Intent-as-Process**: Every user goal spawns a visible, controllable Agent process (`spawn`, `pause`, `fork`, `kill`) with explicit token budgets and status observability.
- **Generative UI on Demand**: Instead of switching between 10 static apps, KnitOS synthesizes lightweight, interactive UI cards directly on your canvas for the task at hand.
- **MCP Tool Bus + Capability Guard**: Connects to external tools and local resources through the [Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol), guarded by fine-grained, revocable capability policies.
- **Time-Travel Snapshots**: Changes to the workspace graph and managed local files can be inspected and restored from checkpoints.

## Traditional OS vs. KnitOS

| OS Primitive | Traditional OS | KnitOS (AI-Native OS) |
| :--- | :--- | :--- |
| **Desktop** | Static grid of app icons & overlapping windows | Infinite interactive **Graph Canvas** |
| **File System** | Hierarchical folder tree (`/a/b/c`) | **Graph & Hypergraph VFS** (semantic relations + task hyperedges) |
| **Process** | OS binary process (`PID`) | **Agent Process** (`spawn`, `fork`, `pause`, `checkpoint`) |
| **Memory** | Virtual RAM paging to disk | **Virtual Context Memory** (paging graph sub-contexts into LLM windows) |
| **System Calls** | POSIX syscalls | Standardized **[MCP](https://github.com/modelcontextprotocol/modelcontextprotocol) Tool Bus** |
| **Security** | Coarse user/file `rwx` bits | **Capability Policy Guard** + **Time-Travel Rollback** |
| **UI Layer** | Fixed pre-built applications | **Generative UI** synthesized on demand |

## Architecture Overview

```mermaid
flowchart TB
  UI[Graph Canvas & Generative UI Shell<br/>apps/desktop] --> Kernel[Agent Kernel & Scheduler<br/>packages/kernel]
  Kernel <--> VFS[Graph & Hypergraph VFS<br/>packages/graph-vfs]
  Kernel --> GenUI[Generative UI Protocol<br/>packages/gen-ui]
  Kernel --> Bus[MCP Tool Bus & Policy Guard<br/>packages/mcp-bus]
  Bus --> Snap[Time-Travel Snapshot Engine<br/>packages/snapshot]
  Bus --> Tools[Local Files / Shell / External MCP Servers]
```

## Project Structure

```text
knit-os/
├── apps/
│   └── desktop/          # Web / Electron infinite graph canvas & Generative UI shell
├── packages/
│   ├── kernel/           # Intent parser, Agent process scheduler, lifecycle manager
│   ├── graph-vfs/        # Semantic Graph & Hypergraph virtual file system + memory paging
│   ├── mcp-bus/          # MCP tool router + capability-based permission guard
│   ├── gen-ui/           # Declarative Generative UI schema & sandboxed renderer
│   └── snapshot/         # Action logging, state checkpoints, and one-click rollback
└── docs/
    ├── VISION_AND_IDEAS.md  # Full product vision, landscape analysis & positioning (ZH)
    ├── ARCHITECTURE.md      # Technical architecture, schemas & stack choices
    └── MVP_ROADMAP.md       # 4-week v0.1 MVP implementation plan
```

## Security and Privacy

The design keeps workspace data and snapshots local by default. Calls to remote models and tools require user authorization for the destination and the scope of data they receive. Tool access is scoped to the task, and writes to managed local files require approval. Public demos and examples use synthetic data.

## Roadmap

- [x] **Phase 0 — Concept & Architecture**: Define OS primitives, graph/hypergraph data model, and monorepo skeleton.
- [ ] **Phase 1 — v0.1 MVP (Interactive Concept OS)**:
  - Infinite graph canvas with node/hyperedge visualization
  - Intent command bar spawning mock + real LLM agent processes
  - Basic Graph VFS backed by local SQLite
  - Generative UI card rendering for 2–3 end-to-end demo workflows
  - Zero-API-key **Demo Mode** so anyone can try KnitOS in 30 seconds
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
