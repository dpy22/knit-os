# KnitOS 构想与产品设计记录

> KnitOS 是面向人机协作的用户态概念型 AI 操作系统。本文记录项目背景、核心设计、生态定位和开源发布计划。

## 1. 为什么做 KnitOS？

以整理一批实验记录为例。选资料、交给 Agent、核对输出、修改判断和恢复进度是同一件工作。KnitOS 把这些状态保存在同一项可继续的任务里。

1. **资料范围**。任务保存明确选中的来源。需要检查引用、跨目录资料或分组时，可以打开关系图。
2. **共享成果**。Agent 交回带出处的草稿，用户在草稿上改动，再把修订交还下一次执行。
3. **运行控制**。任务保留运行状态和检查点，支持暂停、恢复、停止和分叉。执行权限在任务中查看和确认。

---

## 2. 核心 OS 原语映射

| 传统 OS 概念 | KnitOS 对应原语 | 设计说明 |
| :--- | :--- | :--- |
| **桌面（Desktop）** | **任务列表、搜索和 Library** | 任务列表显示正在运行、等待决定和可审阅的工作。关系图按需打开。 |
| **文件系统（FS）** | **图谱语义文件系统（Graph VFS）** | 文件、网页、笔记、代码、Agent 产物皆为节点；**超边（Hyperedge）** 表达“同一任务/项目上下文涉及的多个实体集合”。 |
| **进程（Process）** | **持久任务与 Agent 尝试** | 任务保存目标与当前成果，Agent 尝试记录运行态和使用量。内核支持暂停、恢复、停止和分叉。 |
| **虚拟内存（Virtual Memory）** | **虚拟上下文分页（Context Paging）** | 将 LLM 有限的 Context Window 视为 RAM，基于图谱邻域与语义相关性自动将子图换入/换出上下文。 |
| **系统调用（Syscall）** | **统一工具总线（MCP Bus）** | 通过 [Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) 接入本地与外部工具，告别脆弱的 GUI 模拟点击。 |
| **权限与文件系统快照** | **能力守卫与时间旅行回滚** | 声明式最小权限策略（Capability-based）+ 操作级快照，支持一键撤销 Agent 的连续操作。 |
| **应用程序（Apps）** | **生成式 UI（Generative UI）** | 根据当前任务生成对比表、表单或审阅卡片，供用户检查和继续编辑。 |

---

## 3. 生态定位与参考项目

KnitOS 要验证的是，跨工具的工作能否以同一项任务交接。用户可以从证据回到原文，接管草稿，再交还执行。以下项目提供了内核层和工具层的参考。

- **Agent 调度内核**：[AIOS (Rutgers)](https://github.com/agiresearch/AIOS)（[论文](https://arxiv.org/html/2403.16971v4)）率先系统化研究 LLM Agent 调度与上下文切换；[OpenFang](https://github.com/rightnow-ai/openfang) 探索了 Rust 编写的高性能 Agent OS 运行时。
- **虚拟上下文记忆**：[Letta (原 MemGPT)](https://github.com/letta-ai/letta) 开创了类 OS 虚拟内存的上下文管理思路并演进出 [Context Repositories](https://www.letta.com/blog/context-repositories/)；[vMem](https://github.com/soolaugust/vMem) 尝试直接用分页/淘汰原语管理共享记忆。
- **标准工具协议与沙箱**：[Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) 成为事实上的工具总线标准；[E2B](https://github.com/e2b-dev/e2b) 提供隔离的 Agent 云端沙箱运行时。
- **自然语言交互**：[Open Interpreter](https://github.com/openinterpreter/openinterpreter) / [01](https://github.com/openinterpreter/01) 探索了以自然语言/语音作为计算机主入口。

---

## 4. GitHub 开源传播与 Star 增长策略

为了让 KnitOS 在 GitHub / Hacker News / X / Reddit 上快速获得关注和 Star，产品和工程设计从第一天起围绕以下 3 点展开：

1. **20 秒无剪辑首屏 Demo（核心传播素材）**
   - 场景 1：**比较本地资料**。选中文本记录，输入想比较的事项。点开对比表中的出处，修订意见，再展示任务暂停后的恢复。
   - 场景 2：**代码库探索与安全修改** — 指向一个本地目录，Agent 进程并行分析模块依赖并在画布上连线，提出修改方案前触发权限守卫弹窗，改完不满意可点击“时间旅行”一键回滚。
   - 场景 3：**分叉对比（Fork）**。基于同一批保存的资料，对照不同目标或不同模型的草稿。
2. **零门槛 30 秒体验（Built-in Demo Mode）**
   - 运行 `pnpm dev` 即可打开用合成资料在本地执行的样例。需要模型推理时可按任务授权 OpenAI。
3. **清晰的可扩展接口吸引共建**
   - 将 **Generative UI 组件模板**、**MCP 工具插件**、**图布局/检索算法** 解耦为独立目录，并在 GitHub Issues 中提前整理 `good first issue` 列表。
