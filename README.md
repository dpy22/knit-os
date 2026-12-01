# KnitOS

> **A user-space AI operating system for delegated work.**

KnitOS is a concept operating system for human–AI collaboration. Give an agent a goal, trace its output to evidence, and decide which changes to keep. The long-term design gives each goal its own isolated view of a user-authorized project directory.

[Open the OS Playground on GitHub Pages](https://dpy22.github.io/knit-os/#playground). Run two goals over synthetic experiment logs and a cleaning script, inspect evidence, edit the review threshold, and commit or roll back changes in a virtual directory. The simulation runs in one browser tab with zero installation, API keys, or external service requests.

**Project status.** The Week 1–2 local workspace ships a graph library, a single-slot scheduler, resumable source comparisons, and optional request-by-request OpenAI approval. The Pages demo simulates the planned Realm, parallel Goals, Overlays, provenance, and effect guard. The real directory runtime, Linux sandbox, and bootable distribution are planned.

## Preview the Playground locally

Serve the static site from the repository root, then open [the local Playground](http://127.0.0.1:4174/#playground).

```sh
python3 -m http.server 4174 --bind 127.0.0.1 --directory site
```

With the server running, the Playwright acceptance check exercises the full interaction at 1280 px and 375 px and checks browser errors, CSP, and network requests. Run it from the repository root in another terminal.

```sh
pw() { npx --yes --package=@playwright/cli@0.1.25 playwright-cli -s=knitos-playground "$@"; }
pw install-browser chromium
pw open http://127.0.0.1:4174/ --browser=chromium
pw run-code --filename=tests/playground.pw.js
pw close
```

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

## Current system design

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
├── site/                  # Static GitHub Pages site and synthetic OS Playground
├── tests/                 # Playwright acceptance checks for the Playground
└── docs/
    ├── VISION_AND_IDEAS.md  # Product rationale and concepts (ZH)
    ├── ARCHITECTURE.md      # Current data path and target architecture (ZH)
    ├── MVP_ROADMAP.md       # Week 1–2 baseline and the Stage 1 milestones (ZH)
    └── OS_ROADMAP_PLAN.md   # Track 0 and the three runtime stages (ZH)
```

## Security and Privacy

The local workspace database stays on the device by default. OpenAI receives only the task inputs shown in the request preview after the user authorizes that request. The Playground uses synthetic files held in browser memory. Its model calls, external sends, and file changes are simulations. The planned runtime adds Realm-level policy, local data loss prevention (DLP), and structured receipts for effects.

## Roadmap

- [x] **Week 1–2 baseline** — local graph library and resumable tasks with evidence review.
- [x] **Track 0** — synchronized architecture docs and a zero-install OS Playground.
- [ ] **Stage 1** — macOS and Linux user-space runtime with directory mounting, isolated Overlays, concurrent Goals, editable Artifacts, and an effect guard.
- [ ] **Stage 2** — Linux-native isolation with Rust `knitos-sandbox`, controlled network egress, and installable `knitosd` packages.
- [ ] **Stage 3** — bootable immutable Linux distribution with a Wayland Goal desktop.

See the [complete OS roadmap](./docs/OS_ROADMAP_PLAN.md), [technical architecture](./docs/ARCHITECTURE.md), and [MVP roadmap](./docs/MVP_ROADMAP.md).

## Inspiration & Related Work

KnitOS builds upon and complements ideas from the open-source AI systems community:

- [AIOS (Rutgers)](https://github.com/agiresearch/AIOS) — LLM Agent Operating System architecture for scheduling and context switching
- [Letta (formerly MemGPT)](https://github.com/letta-ai/letta) — Virtual context management and stateful agent memory
- [Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) — Open standard for connecting models to tools and data
- [E2B](https://github.com/e2b-dev/e2b) — Open-source isolated sandbox environments for AI agents
- [OpenFang](https://github.com/rightnow-ai/openfang) — Open-source Agent OS runtime in Rust

## License

MIT License. See [LICENSE](./LICENSE) for details.
