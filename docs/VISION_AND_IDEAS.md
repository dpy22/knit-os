# KnitOS 构想与产品设计记录

> KnitOS 定位为图谱原生的概念型 AI 操作系统。本文记录项目背景、核心设计、生态定位和开源发布计划。

## 1. 为什么做 KnitOS？

传统操作系统（Windows / macOS / Linux）的设计前提是 **“人类亲自点击 App、在树状文件夹里管理文件”**。但在 AI Agent 成为主要执行者之后，这套范式出现了明显错位：

1. **树状目录反直觉**：一项真实任务（比如“整理某篇论文的实验代码、笔记、审稿意见并生成汇报”）往往跨越多个目录和应用，文件之间的关系本质上是**图（Graph）和超图（Hypergraph）**，而不是单一层级树。
2. **固定 App 造成割裂**：用户不得不在浏览器、终端、文档、邮件之间来回复制粘贴，缺乏以“意图”为中心的动态工作面。
3. **缺乏 OS 级的 Agent 控制原语**：当前的聊天框界面看不到 Agent 的状态、依赖、上下文边界，也缺乏类似传统 OS 的进程管理（`ps` / `pause` / `fork` / `kill`）、细粒度权限控制和事务回滚。

KnitOS 在现有操作系统之上设计面向人机协作的用户态操作系统。图谱画布是系统的交互入口，Agent 调度、任务上下文、工具权限和状态恢复由系统统一管理。

---

## 2. 核心 OS 原语映射

| 传统 OS 概念 | KnitOS 对应原语 | 设计说明 |
| :--- | :--- | :--- |
| **桌面（Desktop）** | **活的图谱画布（Living Graph Canvas）** | 无限画布呈现所有活跃实体、任务与动态界面，取代静态桌面图标。 |
| **文件系统（FS）** | **图谱语义文件系统（Graph VFS）** | 文件、网页、笔记、代码、Agent 产物皆为节点；**超边（Hyperedge）** 表达“同一任务/项目上下文涉及的多个实体集合”。 |
| **进程（Process）** | **意图驱动的 Agent 进程** | 用户输入一个目标即 `spawn` 一个或多个 Agent 进程，可视化展示运行态、Token 消耗与依赖连线，支持暂停、分叉与终止。 |
| **虚拟内存（Virtual Memory）** | **虚拟上下文分页（Context Paging）** | 将 LLM 有限的 Context Window 视为 RAM，基于图谱邻域与语义相关性自动将子图换入/换出上下文。 |
| **系统调用（Syscall）** | **统一工具总线（MCP Bus）** | 通过 [Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) 接入本地与外部工具，告别脆弱的 GUI 模拟点击。 |
| **权限与文件系统快照** | **能力守卫与时间旅行回滚** | 声明式最小权限策略（Capability-based）+ 操作级快照，支持一键撤销 Agent 的连续操作。 |
| **应用程序（Apps）** | **生成式 UI（Generative UI）** | 根据当前任务意图，在画布上即时渲染临时交互组件（对比表、表单、审阅卡片、仪表盘），用完即归档为图节点。 |

---

## 3. 生态定位与参考项目

目前 AI-Native OS 的各层已有不少优秀探索，KnitOS 的差异化在于 **将“图谱语义文件系统 + 生成式 UI 桌面 + 进程隐喻”整合为一个视觉直观、开箱即用的概念操作系统**：

- **Agent 调度内核**：[AIOS (Rutgers)](https://github.com/agiresearch/AIOS)（[论文](https://arxiv.org/html/2403.16971v4)）率先系统化研究 LLM Agent 调度与上下文切换；[OpenFang](https://github.com/rightnow-ai/openfang) 探索了 Rust 编写的高性能 Agent OS 运行时。
- **虚拟上下文记忆**：[Letta (原 MemGPT)](https://github.com/letta-ai/letta) 开创了类 OS 虚拟内存的上下文管理思路并演进出 [Context Repositories](https://www.letta.com/blog/context-repositories/)；[vMem](https://github.com/soolaugust/vMem) 尝试直接用分页/淘汰原语管理共享记忆。
- **标准工具协议与沙箱**：[Model Context Protocol (MCP)](https://github.com/modelcontextprotocol/modelcontextprotocol) 成为事实上的工具总线标准；[E2B](https://github.com/e2b-dev/e2b) 提供隔离的 Agent 云端沙箱运行时。
- **自然语言交互**：[Open Interpreter](https://github.com/openinterpreter/openinterpreter) / [01](https://github.com/openinterpreter/01) 探索了以自然语言/语音作为计算机主入口。

---

## 4. GitHub 开源传播与 Star 增长策略

为了让 KnitOS 在 GitHub / Hacker News / X / Reddit 上快速获得关注和 Star，产品和工程设计从第一天起围绕以下 3 点展开：

1. **20 秒无剪辑首屏 Demo（核心传播素材）**
   - 场景 1：**论文/资料研究流** — 拖入几篇 PDF 或 Markdown 笔记，输入“梳理这些资料的核心观点并对比方法差异”，画布自动长出知识节点与超边，现场生成一张可交互对比卡片。
   - 场景 2：**代码库探索与安全修改** — 指向一个本地目录，Agent 进程并行分析模块依赖并在画布上连线，提出修改方案前触发权限守卫弹窗，改完不满意可点击“时间旅行”一键回滚。
   - 场景 3：**进程分叉对比（Fork）** — 对同一个意图右键 `fork` 两个 Agent 进程（例如对比不同架构方案或不同模型输出），在画布上并排生成对比 UI。
2. **零门槛 30 秒体验（Built-in Demo Mode）**
   - 提供 `pnpm dev` / `docker compose up` 一键启动，并内置**无需填写 API Key 的交互式 Demo 模式**（预置模拟场景与流式回放），让路人点开就能体验核心交互，再按需接入自己的 OpenAI / Claude / Gemini / Ollama。
3. **清晰的可扩展接口吸引共建**
   - 将 **Generative UI 组件模板**、**MCP 工具插件**、**图布局/检索算法** 解耦为独立目录，并在 GitHub Issues 中提前整理 `good first issue` 列表。
