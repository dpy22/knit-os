# KnitOS 构想与产品设计记录

KnitOS 是面向人机协作的用户态概念型 AI 操作系统。项目从本地任务原型起步，长期目标是交付可独立启动的 Linux 系统。各阶段的交付范围见 [完整 OS 路线图](./OS_ROADMAP_PLAN.md)。

## 1. 为什么做 KnitOS？

整理一批实验记录时，核查指标和改进清洗脚本可以同时进行。核对结论需要回到原文，用户更正统计口径后，只需要重新计算依赖该口径的条目。脚本经过审阅再合并，发现问题时可以恢复合并前的文件。KnitOS 希望把目标、工作范围、证据、人工修订和恢复点保存在同一个工作现场。

Week 1–2 原型已经支持导入资料、从关系图定位来源、委托可恢复的比较任务，以及逐行核对和修订草稿。当前用户手动选取摘录，内核串行执行任务。[OS Playground](https://dpy22.github.io/knit-os/#playground) 用合成项目在浏览器中模拟后续流程，供访客体验并行调度、证据审阅和安全合并。

## 2. 目标运行时的六个对象

| 对象 | 用户如何使用 |
| :--- | :--- |
| **`Realm`（授权域）** | 选择本机项目目录，设置禁读路径、可用模型及数据出境策略。 |
| **`Goal`（持久目标）** | 委托工作，保存范围、预算、检查点及分叉关系。多个目标可独立并行。 |
| **`Overlay`（推测工作区）** | 每个 Goal 在各自的写时复制视图中工作。用户可以在同一工作区直接介入，审阅后合并、丢弃或分叉。 |
| **`Artifact`（活成果）** | 在比较表、报告或 Diff 中直接改动。人工修改作为 `human_delta` 进入因果链，局部重跑只更新受影响的下游。 |
| **`ProvenanceEvent`（因果事件）** | 从结论回到对应的文件版本、原文行或执行记录。关系图由内核捕获的因果账本投影生成。 |
| **`EffectReceipt`（副作用回执）** | 查看数据发往何处、哪些策略生效、用户作了什么决定。文件合并的回执可指向回滚快照。 |

规划中的外壳提供两种入口。用户通过 Goal Inbox、命令栏和审阅卡片来委托和决策，也能让终端、编辑器或浏览器进入同一个 Goal Overlay，直接操作当前工作内容。

## 3. 使用流畅性与权限

计划中的三环守卫以 Realm 策略为基础。Ring 0 的本地计算在授权工作区内运行。Ring 1 的策略内出境先经过本地 DLP 检查，并记录回执。超出策略的出境和主目录合并由用户确认。Ring 2 的外部写入等不可逆动作必须等待逐次批准。凭据、私密工作区内容和本机路径遵循本地优先原则，公开示例使用合成资料。

## 4. 交付顺序

| 交付范围 | 产品能力 |
| :--- | :--- |
| **Track 0 · GitHub Pages** | 用一个合成 Realm 演示两个独立 Overlay、逐行溯源、局部重跑、效果审批和回滚。页面在当前标签页运行。 |
| **Stage 1 · macOS/Linux 用户态运行时** | 挂载真实目录，处理科研、文档、代码和脚本。引入并发 Goal、可审阅合并、统一工具总线和本地模型路由。 |
| **Stage 2 · Linux 原生运行时** | 保留 TypeScript 控制面，接入 Rust 隔离执行器与强制出境代理，提供可安装的 `knitosd`。 |
| **Stage 3 · 可启动的 Linux 发行版** | 提供不可变系统基底、原子升级回滚和可进入 Goal 工作区的 Wayland 桌面会话。 |

## 5. 生态定位与参考项目

- Agent 调度与内核运行时参考 [AIOS](https://github.com/agiresearch/AIOS) 和 [OpenFang](https://github.com/rightnow-ai/openfang)。
- 长期任务上下文参考 [Letta](https://github.com/letta-ai/letta) 和 [vMem](https://github.com/soolaugust/vMem)。
- 工具互操作与隔离参考 [Model Context Protocol](https://github.com/modelcontextprotocol/modelcontextprotocol) 和 [E2B](https://github.com/e2b-dev/e2b)。
