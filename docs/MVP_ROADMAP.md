# KnitOS v0.1 MVP 实施路线图（4 周冲刺计划）

目标是在 4 周内交付一个可运行的概念型 AI 操作系统。用户可以委托一项工作、核对证据、接管结果，并从保存的进度继续。v0.1 提供本地文件接入、免 Key 演示和显式授权的远程模型调用。

## Week 1：骨架与图谱画布（Graph Canvas + Graph VFS）
- [x] 初始化 `apps/desktop`（Vite + React + Tailwind + React Flow）与本地 Node 后端服务。
- [x] 在 `packages/graph-vfs` 中实现 SQLite 持久化层（`GraphNode`、`GraphEdge`、`Hyperedge` 的增删改查）。
- [x] 实现基础图谱桌面交互：拖拽文件/Markdown 到画布自动建节点、手动/自动创建超边分组、搜索与聚焦子图。
- **里程碑验收**：打开浏览器即可把本地文档变成可交互的图谱节点和超边工作区。

## Week 2：任务入口与可恢复 Agent 内核
- [x] 在 `packages/kernel` 中实现任务持久化、Agent 调度和检查点。SSE 实时更新任务列表、执行进度和使用量。
- [x] 提供默认任务列表、搜索和全局 **⌘K / Ctrl+K**。输入目标并选择资料即可创建任务。按需打开关系图，查看任务、运行和已选来源的连接。
- [x] 实现暂停、恢复、停止和分叉。分叉可更换目标或模型，父子草稿可并排查看。
- [x] 提供免 Key 的本地比较和合成样例。草稿逐项链接到原文行，用户可修订分类和说明，再继续同一任务。
- **验收时**，用同一批材料完成选择、委托、暂停、重新打开、核对证据和继续。OpenAI 路径在每次调用前显示接收方、模型、输出上限和确切的待发送文本。相关复现步骤见 [Week 2 验收](./WEEK2_ACCEPTANCE.md)。

## Week 3：生成式 UI 与 MCP 工具总线（GenUI + MCP + Policy Guard）
- [ ] 在 `packages/gen-ui` 中实现首批 4 种核心声明式卡片：`SummaryCard`、`ComparisonTable`、`ChecklistCard`、`MarkdownEditorCard`。
- [ ] 在 `packages/mcp-bus` 中接入 2 个高频内置工具（本地文件读写、网页抓取/检索），并预留标准 MCP Server 挂载配置。
- [ ] 实现 **Policy Guard 审批弹窗**：写入文件或执行敏感工具前，Agent 进程进入 `waiting_approval` 状态并由用户一键放行或拒绝。
- **验收时**，Agent 处理用户选定的跨文档资料，在同一个任务中生成可交互的对比表或待办卡片。若需要调用工具，用户能在任务中核对权限范围并作出决定。

## Week 4：时间旅行快照、打磨与 GitHub 发布
- [ ] 在 `packages/snapshot` 中实现操作历史时间轴与一键状态回滚（恢复图谱节点与受控文件）。
- [ ] 视觉与动效打磨（暗色/亮色极简主题、节点入场与连线流动动画）。
- [ ] 录制 20–30 秒高质量无剪辑 Demo GIF/视频，完善 `README.md` 与 `CONTRIBUTING.md`。
- [ ] 准备 5–8 个 `good first issue`（如新增 GenUI 组件、新增 MCP 连接器、图谱自动布局优化），发布 v0.1.0。
