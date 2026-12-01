export const taskStatuses = ['queued', 'running', 'waiting_approval', 'paused', 'review', 'completed', 'failed', 'cancelled'] as const;
export const providers = ['demo', 'openai'] as const;
export const classifications = ['match', 'different', 'incomplete'] as const;
export const taskLimits = {
  goal: 800, sources: 6, lines: 160, sourceCharacters: 6_000, rows: 16,
  correction: 600, followUp: 800, minOutputTokens: 256, maxOutputTokens: 4_096, defaultOutputTokens: 2_400,
} as const;

export type TaskStatus = typeof taskStatuses[number];
export type ProviderId = typeof providers[number];
export type Classification = typeof classifications[number];
export type TaskStep = 'context' | 'compare' | 'verify';

export interface SourceInput {
  title: string;
  text: string;
  nodeId?: string;
  truncated?: boolean;
}

export interface TaskSource {
  id: string;
  title: string;
  nodeId?: string;
  lines: string[];
  truncated: boolean;
}

export interface Citation {
  sourceId: string;
  line: number;
  value: string;
}

export interface CandidateRow {
  label: string;
  cells: Citation[];
}

export interface ReviewEdit {
  classification: Classification;
  note: string;
}

export interface ComparisonRow extends CandidateRow {
  id: string;
  classification: Classification;
  review?: ReviewEdit;
}

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AgentRun {
  id: string;
  startedAt: number;
  endedAt?: number;
  status: 'running' | 'completed' | 'paused' | 'cancelled' | 'failed';
  usage?: ModelUsage;
}

export interface TaskEvent {
  at: number;
  message: string;
}

export interface TaskSummary {
  id: string;
  parentId?: string;
  goal: string;
  status: TaskStatus;
  provider: ProviderId;
  model?: string;
  outputTokenLimit: number;
  revision: number;
  sourceCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface Task extends TaskSummary {
  sources: TaskSource[];
  checkpoint: { step: TaskStep; prepared: number; candidate?: ComparisonRow[] };
  draft: ComparisonRow[];
  followUp?: string;
  runs: AgentRun[];
  events: TaskEvent[];
  failure?: string;
}

export interface NewTask {
  goal: string;
  provider: ProviderId;
  model?: string;
  outputTokenLimit: number;
}

export interface RemoteApproval {
  destination: string;
  model: string;
  revision: number;
  outputTokenLimit: number;
  /** The exact user message, without the provider credential or system instructions. */
  payload: string;
}

export interface RemoteProvider {
  model: string;
  destination: string;
  compare(task: Task, signal: AbortSignal): Promise<{ rows: CandidateRow[]; usage: ModelUsage }>;
}

export type TaskCommand = 'approve' | 'pause' | 'resume' | 'cancel' | 'accept';
