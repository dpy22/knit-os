# KnitOS 技术架构

本文记录 Week 1–2 已交付的数据路径、Track 0 浏览器模拟和规划中的运行时。里程碑、对象类型草案与验收指标见 [完整 OS 路线图](./OS_ROADMAP_PLAN.md)。

## 1. 当前本地原型（Week 1–2）

```mermaid
flowchart LR
  Desktop[React 任务列表与图谱资料库] --> Daemon[同源 API 与 SSE · 本机 Node Daemon]
  Daemon --> Graph[Graph VFS]
  Daemon --> Kernel[单槽 TaskKernel]
  Graph --> SQLite[(本机 SQLite)]
  Kernel --> SQLite
  Kernel --> Demo[本地确定性比较]
  Kernel --> Approval[逐次请求授权] --> OpenAI[OpenAI Responses API]
```

- **界面与服务。** `apps/desktop` 使用 React、Vite、Tailwind CSS 和 React Flow。开发模式由 Vite 代理 `/api`，生产模式由 `apps/daemon` 同源提供页面和 API。服务只监听回环地址，并检查 API 的 Host、Origin 和变更请求标头。SSE 发布发生变化的任务 ID，客户端再读取本机记录。
- **存储。** `packages/graph-vfs` 用 SQLite 保存文件副本、节点、有向边和超边。外键、WAL 和事务用于维护导入、移动和组成员变更。搜索匹配标题、摘要及可识别的 UTF-8 正文。节点聚焦显示直接邻居及其所属超边的成员。
- **执行与恢复。** `packages/kernel` 保存目标、选中的摘录、检查点、草稿和审阅修订。执行尝试有独立的状态、时间和用量记录。单槽调度器按队列运行，支持暂停、恢复、停止与分叉。重启后未完成的尝试等待用户恢复，已持久化的模型结果可继续在本地校验。
- **模型与证据。** 本地样例按标签提取字段。OpenAI 适配器指向固定的 Responses API，按任务版本展示接收方、模型、输出上限及完整待发送文本，授权后才发出请求。内核核对每个比较值与保存的引用行。当前关系视图基于任务、运行与选中来源的记录。

数据结构以 [Graph VFS 类型](../packages/graph-vfs/src/types.ts) 和 [内核类型](../packages/kernel/src/types.ts) 为准。`packages/snapshot`、`packages/mcp-bus` 与 `packages/gen-ui` 目前保留设计说明。

## 2. Track 0 浏览器模拟

GitHub Pages 从 [`site/`](../site/) 提供静态 HTML、CSS、字体和原生 JavaScript。Playground 在浏览器内存里启动两个模拟 Goal，各自共享只读初始目录快照并保存自己的写入。指标和 Diff 可逐行追溯。因果事件引用其父事件，同一批事件同时生成因果链和关系图。

指标口径修改记为 `human_delta`，沿依赖更新受影响的审阅行。模拟守卫为被策略锁定的 `.env` 拦截和 Ring 2 审批写入 `EffectReceipt`。合并以一次目录状态替换应用 Overlay 写入，回滚恢复上一次合并前的目录快照。刷新页面或点击 **Reset** 可清空现场。

页面使用相对路径和同源静态资源。CSP 禁止连接、内联脚本、内联样式和表单出站。实验日志、脚本和收件人均为合成数据，全部操作在当前标签页内完成。

## 3. 目标运行时的五层架构（规划）

| 层 | 职责 | 首次落地 |
| :--- | :--- | :--- |
| **L4 · 人机双平面外壳** | Goal Inbox、命令栏、审阅与溯源面板，以及进入同一 Goal Overlay 的终端、编辑器和浏览器。 | Stage 1 用户态，Stage 3 接入 Wayland 会话。 |
| **L3 · Goal Kernel** | TypeScript 控制面负责并发调度、持久检查点、活成果和模型路由。 | Stage 1，延续 Node.js 与 SQLite。 |
| **L2 · 溯源、权限与副作用** | 从执行记录投影因果图，以统一的能力总线连接内置工具与 MCP，检查三环策略并记录副作用回执。 | Stage 1。 |
| **L1 · 推测执行与存储** | `WorkspaceIsolationDriver` 管理读写视图与合并，目录监听和 SQLite FTS5 建立索引，`EgressGuard` 检查出境。 | Stage 1 可移植驱动，Stage 2 对接 Rust `knitos-sandbox`。 |
| **L0 · 不可变 Linux 基底** | 提供只读系统根、原子更新和启动回滚。 | Stage 3。 |

目标控制面使用六类对象。`Realm` 保存授权目录与策略，`Goal` 保存任务与检查点，`Overlay` 保存独立写入及合并基准，`Artifact` 保存结构化成果及人工修订，`ProvenanceEvent` 保存来源和因果边，`EffectReceipt` 保存副作用的目的地、决策及可用的回滚引用。

## 4. 规划中的执行与权限路径

1. 用户授权 `Realm` 及策略。索引器遵循忽略规则和禁读路径，隔离驱动为每个 `Goal` 创建独立的 `Overlay`。操作读取受约束的路径，并记录来源版本和行号。
2. 调度器在 Realm 的策略内执行。**Ring 0** 在本机运行，包含受限的本地工具和 Ollama。**Ring 1** 按策略审查模型请求，由本地出口网关拦截敏感数据，越界出境和主目录合并需要人工决定。**Ring 2** 等待对具体外部写入或其他不可逆操作的批准。
3. 内核写入因果事件并生成 `Artifact`。审阅者的 `human_delta` 进入账本，后续运行只沿依赖更新受影响结果。主目录有冲突时保留现有内容供审阅，合并成功后可借助事先保存的快照恢复。
4. Stage 2 将隔离执行接到 Linux 的 OverlayFS 或 Btrfs、Namespaces、Landlock 和 seccomp。强制出口代理承接出境策略。Stage 3 将运行时装入可启动的不可变镜像，由 Wayland Goal 会话提供桌面入口。
