# KnitOS 技术架构设计

## 1. 总体分层架构

KnitOS 采用 **TypeScript Monorepo（pnpm workspaces）**，通过浏览器和设备上的本地 Node 服务交付。下面的分层记录目标设计，各周的数据路径记录已交付的能力。

1. **`apps/desktop`（任务与资料库）**
   - 基于 React 19 + Vite + Tailwind CSS + React Flow（或自研 Canvas/WebGL 混合层）。
   - 默认进入任务列表，通过搜索和全局命令栏找回或创建任务。在任务中查看草稿、来源、进度和运行记录。Library 为文件图谱提供单独入口。
2. **`packages/kernel`（Agent 调度内核）**
   - 负责将用户自然语言意图解析为结构化任务图（Task DAG），分配并调度一个或多个 `AgentProcess`。
   - 管理进程状态机（`pending` -> `running` -> `waiting_approval` -> `paused` -> `completed` / `failed`）与 `fork` / `kill` / `checkpoint` 原语。
   - 抽象统一的 LLM Provider 接口，支持云端模型（OpenAI / Anthropic / Gemini）与本地模型（Ollama / vLLM）动态路由。
3. **`packages/graph-vfs`（图谱与超图语义文件系统）**
   - 底层使用本地 SQLite（WAL 模式，零外部数据库依赖，方便一键启动）存储图节点、有向边、**超边（Hyperedge）** 及轻量向量/全文索引（FTS5）。
   - 实现 **Context Paging**：当某个 Agent 进程启动时，根据意图节点沿图谱/超边执行 k-hop 邻域检索与相关性排序，动态拼装受 Token 预算约束的上下文包。
4. **`packages/mcp-bus`（工具总线与能力权限守卫）**
   - 标准 MCP Client 管理器，负责发现、挂载与调用本地及远程 MCP Server。
   - 内置 **Policy Guard**：在每次工具调用前检查声明式权限规则（如只读白名单、写入确认、高危命令拦截），拦截需人工审批的敏感动作。
5. **`packages/gen-ui`（生成式 UI 协议与安全渲染器）**
   - 定义一套声明式 JSON UI Schema（如 `ComparisonTable`、`ChecklistCard`、`DiffViewer`、`ChartCard`、`FormCard` 等），避免直接执行不安全的任意脚本。
   - Agent 输出符合 Schema 的交互界面并呈现在任务中，用户操作写回任务或图谱状态。
6. **`packages/snapshot`（时间旅行快照与回滚引擎）**
   - 记录图谱状态变更与本地文件修改前的快照（Event Sourcing + 文件 Copy-on-Write / Git-like Diff）。
   - 支持在时间轴上回看变更，并将图谱与受控本地文件恢复到已记录的检查点。

### Week 1 本地数据路径

- `apps/desktop` 通过同源 `/api` 与 `apps/daemon` 通信。开发模式由 Vite 代理到本地 Node 服务，生产模式由 Node 服务同时提供静态页面和 API。两种模式均使用回环地址。
- 导入的文件副本和图谱状态保存在 `.knitos/workspace.sqlite`。`node:sqlite` 启用外键约束和 WAL。批量导入、移动和修改超边成员使用事务。一个节点可同时属于多个超边。
- 当前搜索匹配标题、摘要和可识别的 UTF-8 正文。节点聚焦包括直接连线的邻居及其所属分组的成员，分组聚焦展示该超边和成员。全文索引和上下文分页在后续阶段接入。

### Week 2 任务与执行

- 任务长期保存目标、选中的文本摘录、检查点和审阅草稿。一次 Agent 尝试有独立 ID、状态、起止时间及供应商返回的使用量。SQLite 更新使用版本检查，任务列表与引用图共享同一份记录。
- 内核按队列处理任务，保存来源准备、比较和证据校验后的进度。暂停和停止会中断活动尝试，迟到的返回结果不会覆盖任务。服务重启后，待执行与执行中的任务等待用户恢复。已保存的可审阅比较可在本地完成校验和展示。
- 本地演示按标签提取字段。OpenAI 适配器使用固定的 Responses API 地址，发送目标、跟进、选中摘录和已保存修订。请求需针对当前任务版本授权，后续需要再次远程计算时单独授权。模型生成的每个值必须逐字匹配任务摘录中的引用行。
- SSE 只发布变化的任务 ID，客户端再通过本机同源 API 读取最新记录。任一挂载视图都可恢复同一任务的状态。

### 数据与权限边界

- 工作区数据与快照默认保存在本地。Agent 向远程模型或 MCP 工具发送数据前，需要取得用户对接收方及数据范围的授权，并仅传输任务所需的内容。
- 以任务为单位授权工具和文件访问。写入受控本地文件及调用其他敏感工具前，由权限守卫发起审批。
- 默认仅记录诊断所需的运行元数据。凭据、模型上下文和文件正文应在写入日志或导出诊断信息前剔除。

---

## 2. 核心数据模型（TypeScript 草案）

```ts
export type NodeKind =
  | 'file'
  | 'note'
  | 'web'
  | 'intent'
  | 'agent_process'
  | 'gen_ui'
  | 'tool_result';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  title: string;
  summary?: string;
  contentRef?: string;          // 本地路径、URL 或内容哈希
  metadata: Record<string, unknown>;
  position?: { x: number; y: number };
  createdAt: number;
  updatedAt: number;
}

export interface GraphEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relation: 'spawned' | 'references' | 'produced' | 'depends_on' | 'forked_from';
  weight?: number;
}

/**
 * 超边（Hyperedge）：把一次任务、项目或工作区上下文涉及的任意多个节点聚合成逻辑集合，
 * 取代传统的“文件夹”。同一个节点可以同时属于多条超边。
 */
export interface Hyperedge {
  id: string;
  label: string;
  nodeIds: string[];
  color?: string;
  createdAt: number;
}

export interface AgentProcess {
  pid: string;
  intentNodeId: string;
  parentPid?: string;           // 支持 fork 语义
  status: 'pending' | 'running' | 'waiting_approval' | 'paused' | 'completed' | 'failed';
  model: string;
  tokenBudget: number;
  tokensUsed: number;
  mountedNodeIds: string[];     // 当前换入虚拟上下文内存的节点
  createdAt: number;
}
```

---

## 3. 技术选型建议（v0.1 务实原则）

| 层级 | 选型 | 理由 |
| :--- | :--- | :--- |
| **包管理与构建** | `pnpm` + `Turborepo`（按需） | 轻量、Monorepo 依赖管理清晰 |
| **前端框架** | React 19 + TypeScript + Tailwind CSS | 生态最成熟，适合快速构建精致动效 |
| **图谱画布** | `@xyflow/react` (React Flow) | 节点自定义极强，支持把 Generative UI 直接嵌进图节点 |
| **本地存储** | Node.js `node:sqlite` | SQLite WAL 持久化，随 Node.js 提供，无需单独安装数据库或原生扩展 |
| **模型与工具** | `@modelcontextprotocol/sdk` + 统一 LLM 适配层 | 原生对接 MCP 生态，不绑定单一模型厂商 |
| **桌面端封装（后期）** | Electron 或 Tauri | v0.1 先做好 Web + 本地 Node Daemon，v0.2 再打包桌面 App |
