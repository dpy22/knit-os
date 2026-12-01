# KnitOS v0.1 MVP 实施路线图（4 周冲刺计划）

目标：在 4 周内交付一个**可运行、视觉震撼、内置零门槛 Demo 模式、且能真实接通大模型与本地文件的 v0.1 版本**，用于发布首个 GitHub Release 与社区传播。

## Week 1：骨架与图谱画布（Graph Canvas + Graph VFS）
- [ ] 初始化 `apps/desktop`（Vite + React + Tailwind + React Flow）与本地 Node 后端服务。
- [ ] 在 `packages/graph-vfs` 中实现 SQLite 持久化层（`GraphNode`、`GraphEdge`、`Hyperedge` 的增删改查）。
- [ ] 实现基础图谱桌面交互：拖拽文件/Markdown 到画布自动建节点、手动/自动创建超边分组、搜索与聚焦子图。
- **里程碑验收**：打开浏览器即可把本地文档变成可交互的图谱节点和超边工作区。

## Week 2：意图命令栏与进程化内核（Intent Bar + Agent Kernel）
- [ ] 在 `packages/kernel` 中实现 `AgentProcess` 调度器与事件流（SSE / WebSocket 实时推送到画布）。
- [ ] 实现顶部全局 **Intent Bar（⌘K）**：输入意图后，画布自动生成 `intent` 节点与 `agent_process` 节点并展示实时连线与 Token 消耗。
- [ ] 实现进程控制原语：`Pause`、`Resume`、`Kill` 以及 `Fork`（分叉对比两个不同 Prompt/模型分支）。
- [ ] 实现 **Built-in Demo Mode**，用合成数据在本地模拟完整的流式演示。
- **里程碑验收**：无需 API Key 即可演示从意图到进程调度和上下文匹配的流程。接入远程模型后，用户须确认接收方和发送的数据范围，Agent 才会调用模型。

## Week 3：生成式 UI 与 MCP 工具总线（GenUI + MCP + Policy Guard）
- [ ] 在 `packages/gen-ui` 中实现首批 4 种核心声明式卡片：`SummaryCard`、`ComparisonTable`、`ChecklistCard`、`MarkdownEditorCard`。
- [ ] 在 `packages/mcp-bus` 中接入 2 个高频内置工具（本地文件读写、网页抓取/检索），并预留标准 MCP Server 挂载配置。
- [ ] 实现 **Policy Guard 审批弹窗**：写入文件或执行敏感工具前，Agent 进程进入 `waiting_approval` 状态并由用户一键放行或拒绝。
- **里程碑验收**：输入一个跨文档分析意图，Agent 自动读取相关节点并直接在画布上渲染出可交互的对比表/待办卡片。

## Week 4：时间旅行快照、打磨与 GitHub 发布
- [ ] 在 `packages/snapshot` 中实现操作历史时间轴与一键状态回滚（恢复图谱节点与受控文件）。
- [ ] 视觉与动效打磨（暗色/亮色极简主题、节点入场与连线流动动画）。
- [ ] 录制 20–30 秒高质量无剪辑 Demo GIF/视频，完善 `README.md` 与 `CONTRIBUTING.md`。
- [ ] 准备 5–8 个 `good first issue`（如新增 GenUI 组件、新增 MCP 连接器、图谱自动布局优化），发布 v0.1.0。
