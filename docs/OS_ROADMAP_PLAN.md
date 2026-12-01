# KnitOS 完整实施计划：从用户态 AI OS 到独立 Linux 发行版

> 本文记录 KnitOS 的完整演进蓝图与分阶段实施计划，作为 [产品构想](./VISION_AND_IDEAS.md)、[技术架构](./ARCHITECTURE.md) 与 [MVP 路线图](./MVP_ROADMAP.md) 的总体规划索引。

## 1. 目标与核心架构原则

将 KnitOS 从当前的“单任务串行、手选文件对比 Web 原型”，演进为**顺畅、可靠、可日常使用、最终可独立安装到电脑上的 AI-native Linux 操作系统**，并**同步建设零安装的 GitHub Pages 交互式体验页**。

已锁定的 4 项架构基石决策：

1. **三阶段演进 + 同步公开体验页**：
   - **Track 0**：同步更新仓库文档与 GitHub Pages（`site/`），打造零安装、纯前端交互式 OS Playground；
   - **Stage 1**：跨平台（macOS/Linux）用户态运行时——真实目录挂载（`Realm`）+ CoW 隔离（`Overlay`）+ 多目标并行 + 自动溯源 + 三环副作用守卫 + 人机共编局部重跑，做到日常工作顺畅可用；
   - **Stage 2**：Linux 原生运行时——引入 Rust 编写的精简底层隔离执行器 `knitos-sandbox`（`OverlayFS`/`Btrfs` + `Namespaces` + `Landlock` + `seccomp` + 强制本地出口代理），打包为可在主流 Linux 发行版直接安装的 `knitosd`；
   - **Stage 3**：独立可启动的不可变 Linux 发行版（`ostree` / Btrfs A-B 只读根分区）+ Wayland Goal 桌面会话（ISO 镜像）。
2. **顺畅与可靠并重（三环副作用守卫）**：采用 **Realm 级策略授权 + 自动 DLP 凭据脱敏 + 全量事后 `EffectReceipt` 账本**；Ring 0（本地 CoW 计算 / 本机 Ollama 模型）与策略内 Ring 1 静默流转，仅越界出境、主目录合并（Commit）与 Ring 2（不可逆外部动作）要求人工确认。
3. **通用本地项目工作区优先**：Stage 1 直面真实日常场景（科研/文档综合分析 + 代码与脚本并行修改验证），告别手动上传文件。
4. **控制面与隔离面解耦**：控制面保持 TypeScript（Node 22 + SQLite）高速演进，底层通过统一 `WorkspaceIsolationDriver` 与 `EgressGuard` 接口抽象，Stage 2 平滑接入 Rust `knitos-sandbox`，控制面无需推倒重写。

---

## 2. 总体五层架构与六个一等内核对象

```mermaid
flowchart TB
  subgraph L4["Layer 4 · Dual-Plane Shell (人机双平面外壳)"]
    DS["Delegation Surface: Goal Inbox / Cmd+K / Review & Diff / Provenance Drawer"]
    DM["Direct Manipulation: 本地 Terminal / Editor / Browser 直接进入 Goal Overlay"]
  end

  subgraph L3["Layer 3 · Goal Kernel — knitosd (TypeScript 控制面)"]
    SCH["Concurrent Goal Scheduler (多目标并行 / Pause / Fork / Surgical Re-run)"]
    ART["Living Artifact Store (Report / Comparison / Diff + human_delta)"]
    RTR["Model Router (OpenAI / Ollama 本地模型 / 自动上下文装载)"]
  end

  subgraph L2["Layer 2 · Provenance, Effect & Policy Plane"]
    PRV["Kernel Provenance Ledger (内核级自动因果账本 -> 自动投影关系图)"]
    EFF["Effect Ring Guard (Ring 0 静默 / Ring 1 策略+DLP / Ring 2 强审批)"]
    BUS["Unified Capability Bus (内置 Realm 工具 + 标准 MCP Client)"]
  end

  subgraph L1["Layer 1 · Speculative Execution & Storage Substrate (驱动接口)"]
    ISO["WorkspaceIsolationDriver (Stage 1: Portable CoW | Stage 2: Rust knitos-sandbox OverlayFS/Namespaces/Landlock)"]
    IDX["Ambient Semantic Index (真实目录监听 + SQLite FTS5 + 内容哈希)"]
    EGR["Local Egress Proxy (出境策略拦截 + DLP 密钥扫描 + EffectReceipt)"]
  end

  subgraph L0["Layer 0 · Immutable Linux Base (Stage 3)"]
    BASE["Immutable RootFS (ostree / Btrfs A-B 原子更新) + Wayland Goal Session"]
  end

  L4 --> L3
  L3 --> L2
  L2 --> L1
  L1 --> L0
```

所有阶段共用 **6 个正交的一等内核对象**（定义在 `packages/kernel` 与 `packages/snapshot`）：

| 内核对象 | 取代的旧概念 | 职责与核心语义 |
| :--- | :--- | :--- |
| **`Realm`（授权域）** | 零散手选文件 / 根目录全局权限 | 用户显式纳管的本机项目或目录，附带默认策略：禁读路径（`.env*`、密钥）、允许出境模型、默认合并方式。 |
| **`Goal`（持久目标）** | 一次性聊天窗口 / 脆弱进程 | 第一等调度单位。包含目标、约束、预算、检查点与父子分叉树；跨重启持久化，支持多 Goal 并行。 |
| **`Overlay`（推测工作区）** | 直接改主目录 / 手动拷贝副本 | 每个 `Goal` 独占的写时复制（CoW）工作视图。Agent 在内自由读写跑脚本；支持原子 `Commit`、一键 `Discard` 或 `Fork`。 |
| **`Artifact`（活成果）** | 静态输出文本 / 孤立 App 文件 | 人与 Agent 共享的结构化产物（`comparison` / `report` / `diff`）。人类直接修改产生 `human_delta`，作为硬约束驱动局部重跑。 |
| **`ProvenanceEvent`（因果账本）** | 手动画图谱 / LLM 口头自述 | 内核与工具总线自动写入的追加式因果日志：记录读取快照版本与行号、命令执行与产出。关系图由账本自动投影生成。 |
| **`EffectReceipt`（副作用回执）** | 黑盒日志 / 繁琐逐次弹窗 | 所有越过本地沙箱的动作（云端模型出境、主目录 Commit、外部写入）均生成结构化回执：接收方、摘要哈希、决策依据与回滚句柄。 |

### 核心类型草案

```ts
export type EffectRing = 0 | 1 | 2;

export interface RealmPolicy {
  allowedProviders: Array<'demo' | 'ollama' | 'openai'>;
  defaultProvider: 'demo' | 'ollama' | 'openai';
  defaultModel?: string;
  /** 永远禁止进入 Overlay 与出境的路径 glob（强制内置 .env*, *.pem, *.key, id_rsa*, .git/config） */
  denyGlobs: string[];
  dlpEnforced: boolean;
  allowLocalCommands: boolean;
}

export interface Realm {
  id: string;
  name: string;
  rootPath: string;            // 本机真实绝对路径（严禁出现在远程 payload 或公开诊断日志中）
  policy: RealmPolicy;
  createdAt: number;
  updatedAt: number;
}

export interface WorkspaceOverlay {
  id: string;
  goalId: string;
  realmId: string;
  driver: 'portable-cow' | 'git-worktree' | 'linux-overlayfs' | 'linux-btrfs';
  baseDigest: string;          // 创建时的目录基准指纹，用于 Commit 时三方冲突检测
  workPath: string;            // 隔离工作目录路径
  status: 'active' | 'committed' | 'discarded' | 'conflict';
  createdAt: number;
}

export interface ProvenanceEvent {
  id: string;
  goalId: string;
  runId: string;
  seq: number;
  kind: 'file_read' | 'file_write' | 'command_exec' | 'model_egress' | 'human_delta' | 'artifact_emit';
  ring: EffectRing;
  subject: Record<string, unknown>; // { relPath, lineStart, lineEnd, contentHash } 或 { command, exitCode }
  parentEventIds: string[];         // 因果父事件，自动构成 Provenance DAG 并支撑局部重跑
  at: number;
}

export interface EffectReceipt {
  id: string;
  goalId: string;
  runId: string;
  ring: 1 | 2;
  action: 'model_egress' | 'overlay_commit' | 'external_tool';
  destination: string;
  policyDecision: 'auto_policy' | 'user_approved' | 'dlp_blocked' | 'user_denied';
  payloadHash: string;
  summary: string;
  rollbackRef?: string;        // Commit 前自动生成的回滚快照引用
  at: number;
}
```

---

## 3. 分阶段详细实施清单

### Track 0：架构文档同步 + GitHub Pages 零安装交互式 Playground

**目标**：让仓库文档准确传达新蓝图，同时让任何访问项目主页的访客**免安装、15 秒亲手体验** KnitOS 的全部核心 OS 理念。

- **文档对齐**（严格区分已实现与规划中，遵守 [AGENTS.md](../AGENTS.md)）：
  - `[MODIFY]` [VISION_AND_IDEAS.md](./VISION_AND_IDEAS.md)
  - `[MODIFY]` [ARCHITECTURE.md](./ARCHITECTURE.md)
  - `[MODIFY]` [MVP_ROADMAP.md](./MVP_ROADMAP.md)
  - `[MODIFY]` [README.md](../README.md)
- **GitHub Pages 交互式体验页**：
  - `[MODIFY]` [site/index.html](../site/index.html) & [site/styles.css](../site/styles.css)
  - `[NEW]` `site/playground.js`
  - **零外链与严苛 CSP**：保持 `default-src 'none'; style-src 'self'; script-src 'self'; font-src 'self'; img-src 'self'`，纯客户端合成数据运行，无任何第三方依赖或外部请求。
  - **可交互体验闭环**：
    1. 虚拟本机 `Realm` 目录树（含合成实验日志、数据脚本、以及被策略自动锁定的 `.env`）；
    2. 一键发起 **2 个并行 Goal**（“核对实验指标异常” + “重构清洗脚本”）在独立 CoW Overlay 中并行执行；
    3. **点击任意结论数值/Diff 行** → 右侧直接展开自动捕获的 `Provenance` 因果链与原文行高亮，可切换自动投影出的关系图；
    4. **直接编辑一条口径（`human_delta`）** → 点击局部重跑（Surgical Re-run），只刷新受影响的下游行；
    5. **三环与 DLP 演示**：展示 Ring 0 静默运行、尝试读取 `.env` 被 DLP 拦截并写入 `EffectReceipt`、以及模拟外部发送（Ring 2）时弹出审批卡片；
    6. **原子 Commit 与一键 Rollback**：将 Overlay 变更合并回虚拟主目录，并支持一键回滚到合并前快照。

---

### Stage 1：用户态 AI-native OS 运行时（macOS & Linux 日常闭环）

拆分为 4 个顺序推进、独立可测的里程碑，**同时保留现有免 Key 本地合成演示与 Week 1–2 回归基线**。

#### M1.1 — `Realm` 真实目录 + 环境式索引 + 跨平台 CoW Overlay 驱动
- **`packages/snapshot`**（`[NEW]` `package.json`, `tsconfig.json`, `src/types.ts`, `src/driver.ts`, `src/portable-cow.ts`, `src/diff.ts`）：
  - 定义统一 `WorkspaceIsolationDriver` 接口（`createOverlay / diff / commit / discard / rollback`）；
  - 实现跨平台 Portable CoW 驱动：macOS APFS 优先使用 `cp -c` 写时复制克隆，Git 仓库支持轻量隔离快照，Linux 非 Btrfs 降级为增量副本；
  - 创建 Overlay 时物理剔除 `denyGlobs` 匹配的敏感文件（`.env*`、私钥等永远不会进入 Agent 可见目录）；
  - **`commit()` 两阶段安全合并**：对比 `baseDigest` 与当前主目录哈希；无冲突则先生成回滚快照再原子替换；若并发 Goal 或用户本人改了同一文件，准确进入 `conflict` 状态并展示三方差异，**绝不静默覆盖用户数据**。
- **`packages/graph-vfs`**（`[MODIFY]` [schema.ts](../packages/graph-vfs/src/schema.ts), [store.ts](../packages/graph-vfs/src/store.ts)；`[NEW]` `src/realm-index.ts`）：
  - 升级 SQLite schema（迁移 `user_version`）：新增 `realms`、`realm_files`、`realm_files_fts`（FTS5 全文索引）、`provenance_events` 表；
  - 实现 `RealmIndexer`：增量扫描并监听本机目录，遵循 `.gitignore` / `.knitosignore` / `denyGlobs`，支持毫秒级自动检索，告别手动传文件；
  - 实现 `projectProvenanceGraph(goalId)`：从 `provenance_events` 自动投影关系图。

#### M1.2 — 多 Goal 并发调度内核 + 通用活成果 + 局部重跑
- **`packages/kernel`**（`[MODIFY]` [types.ts](../packages/kernel/src/types.ts), [store.ts](../packages/kernel/src/store.ts), [scheduler.ts](../packages/kernel/src/scheduler.ts)；`[NEW]` `src/executor.ts`, `src/artifact.ts`）：
  - 将 [scheduler.ts](../packages/kernel/src/scheduler.ts) 的单槽 `#active` 升级为 `Map<string, Execution>` 并发调度器（默认并发上限 3，可配置），每个 Goal 独占 `Overlay` 与 `AbortController`；
  - 强化崩溃恢复：服务重启后自动保留所有已挂载 Overlay、检查点与 `ProvenanceEvent`，等待或按策略恢复；
  - 通用 `Artifact` 支持 `comparison` / `report` / `diff` 三类活成果；人类修订记为 `human_delta`，支持沿因果依赖仅重算受影响下游（Surgical Re-run）。

#### M1.3 — 三环副作用守卫 + DLP 本地出境网关 + 多模型/Ollama 路由
- **`packages/mcp-bus`**（`[NEW]` `package.json`, `tsconfig.json`, `src/rings.ts`, `src/dlp.ts`, `src/tools.ts`, `src/egress.ts`, `src/mcp-client.ts`）：
  - 实现 `EffectRingGuard`：内置 `search_realm`、`read_overlay_file`、`write_overlay_file`、`run_overlay_command` 工具以及标准 MCP Client 挂载；
  - **路径与执行硬约束**：所有 Ring 0 读写与子进程 `cwd` 严格校验 `realpath` 位于 `overlay.workPath` 内，阻断 `..` 路径穿越与符号链接逃逸，每次调用自动记录 `ProvenanceEvent`；
  - **DLP 凭据拦截（`dlp.ts`）**：在所有 Ring 1 出境请求前自动扫描常见 API Key、私钥块、Bearer Token、敏感连接串，命中则立即 `dlp_blocked` 并记入 `EffectReceipt`；
  - **Ring 2 强审批**：任何标记为 Ring 2 的外部写入/不可逆工具必须停在 `waiting_approval`，人工确认后签发一次性短生命周期令牌放行。
- **多模型路由**（`[NEW]` `packages/kernel/src/router.ts`, `packages/kernel/src/ollama.ts`；`[MODIFY]` [openai.ts](../packages/kernel/src/openai.ts)）：
  - 支持 `demo`（免 Key 本地合成）、`ollama`（本机 `127.0.0.1:11434`，归属 **Ring 0 零出境**）、`openai`（经 `EgressGuard` + DLP 检查，归属 **Ring 1 策略出境**），每次出境均落盘 `EffectReceipt`。

#### M1.4 — Dual-Plane Shell 与日常狗食闭环
- **`packages/gen-ui`**（`[NEW]` `package.json`, `tsconfig.json`, `src/schemas.ts`）：定义克制、高可靠性的 5 类审阅卡片协议（`DiffCard`、`ComparisonTable`、`ReportDraft`、`DecisionCard`、`ProvenanceDrawer`）。
- **`apps/daemon`**（`[MODIFY]` [server.ts](../apps/daemon/src/server.ts), [tasks.ts](../apps/daemon/src/tasks.ts)；`[NEW]` `src/realms.ts`）：新增 `/api/realms`、`/api/tasks/:id/{diff,commit,rollback,provenance,receipts}` 接口，保持严格 loopback + Origin/Header 安全边界。
- **`apps/desktop`**（`[MODIFY]` [TaskDesk.tsx](../apps/desktop/src/tasks/TaskDesk.tsx), [Composer.tsx](../apps/desktop/src/tasks/Composer.tsx), [TaskDetail.tsx](../apps/desktop/src/tasks/TaskDetail.tsx)；`[NEW]` `RealmBar.tsx`, `DiffReview.tsx`, `ProvenanceDrawer.tsx`）：
  - Goal Inbox 按“需要决定（审批/冲突/审阅）/ 并行运行 / 可合并 / 已完成”分组；
  - `⌘K / Ctrl+K` 直接对当前 `Realm` 说话交办，无需选文件；
  - 详情页支持点击结论直达原文行、直接改写 `human_delta` 局部重跑、查看完整 `EffectReceipt` 审计账本、一键复制 Overlay 路径在终端/IDE 直接介入，以及原子 Commit / 一键 Rollback。

---

### Stage 2：Linux 原生隔离运行时（`knitosd` + Rust `knitos-sandbox`）

待 Stage 1 经过真实日常工作验证后，无缝切换到底层 Linux 内核原语，控制面零重写：

- **`[NEW]` `native/knitos-sandbox/`（Rust Workspace）**：通过本地 Unix Domain Socket（JSON-RPC）挂在 `knitosd` 下，提供 4 项内核能力：
  1. **原生 `OverlayFS` / `Btrfs subvolume` 驱动**：实现 `WorkspaceIsolationDriver`，超大代码库毫秒级创建 Overlay 且近零额外空间；
  2. **Linux 内核沙箱执行器**：`CLONE_NEWUSER | CLONE_NEWNS | CLONE_NEWPID | CLONE_NEWNET` + **Landlock LSM** 最小文件权限 + **seccomp-bpf** 系统调用白名单；
  3. **网络命名空间强制出口代理**：沙箱内无直连公网路由，所有出站流量强制经过 `knitosd` 的 Local Egress Proxy，从内核网络层彻底杜绝绕过 DLP 的数据泄露；
  4. **内核级 `fanotify`/`inotify` 索引与溯源采集**：直接从内核事件与 Overlay `upperdir` 自动生成精准 `ProvenanceEvent`。
- **发行版安装支持**：提供 `systemd` 服务单元、CLI（`knitos realm add` / `knitos goal run`）及 `.deb` / `.rpm` / Arch `PKGBUILD` 打包脚本。

---

### Stage 3：独立可启动的不可变 Linux 发行版与 Wayland 桌面

- **`[NEW]` `os/image/`（不可变系统基底）**：基于 `bootc` / `ostree`（或 Btrfs 只读根分区 + A/B 原子更新 + `systemd-boot`）构建可复现镜像；`/usr` 永远只读不可变，Agent 绝对无法破坏操作系统本身，系统级升级与回滚全原子化。
- **`[NEW]` `os/wayland-shell/`（Wayland Goal 桌面会话）**：基于轻量 Wayland 合成器（如 `smithay` / `wlroots`）承载顶层 Goal Inbox + Command Bar + 审阅卡片；从任意 Goal 拉起的 Terminal、IDE、Browser 自动进入该 Goal 的 Mount Namespace（同一份 Overlay 现场），切换 Goal 即切换整套工作上下文。
- **镜像构建与启动验证**：提供 `Containerfile` / `mkosi` 流水线输出可刻录 U 盘或 QEMU/KVM 启动的 ISO 镜像。

---

## 4. 验证与可靠性保障计划

### 自动化测试（每批提交必过）
1. **核心回归与构建**：`pnpm typecheck && pnpm test && pnpm build`。
2. **可靠性与安全专项测试**：
   - `packages/snapshot`：并行修改无冲突原子 Commit、同文件并发修改触发 `conflict` 绝不覆盖、`rollback()` 100% 字节级还原、符号链接与路径穿越拦截；
   - `packages/mcp-bus`：`.env`/私钥物理不可见于 Overlay、含伪造 API Key 的出境文本被 `dlp_blocked` 拦截、Ring 2 无审批令牌拒绝执行；
   - `packages/kernel`：3 个 Goal 并发运行/暂停/分叉互不干扰、守护进程强杀重启自动恢复状态与溯源链、`human_delta` 局部重跑。
3. **GitHub Pages Playground 浏览器验收**：Playwright 在桌面（1280px）和手机（375px）端验证零控制台错误、零 CSP 违规、零外链请求，以及全套交互闭环。
4. **Linux 阶段 CI**：GitHub Actions Linux runner 跑 `cargo test`（真实 UserNS + OverlayFS + Landlock），Stage 3 用 QEMU/KVM 无头验证 ISO 启动与 A/B 回滚。

### 人工日常验收（Stage 1 完成后）
在本机一个合成或测试项目目录绑定 `Realm`，同时下发 2 个并行任务，验证：
- 零手动上传文件、Ring 0 全程零打断；
- 发现异常指标 1 次点击直达原文行，直接修改口径并局部重跑；
- 审阅 Diff 一键原子 Commit，并实测一次一键 Rollback 无损还原；
- 打开 `EffectReceipt` 确认每一次外部出境完全透明可追溯。
