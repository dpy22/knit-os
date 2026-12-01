import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { compareLocally, prepareSources, retainReviews, verifyRows } from './compare.ts';
import { TaskError } from './error.ts';
import { approvalPayload } from './openai.ts';
import { sampleGoal, sampleSources } from './sample.ts';
import { TaskStore } from './store.ts';
import { classifications, taskLimits } from './types.ts';
import type {
  AgentRun, ModelUsage, NewTask, RemoteApproval, RemoteProvider, ReviewEdit,
  SourceInput, Task, TaskCommand, TaskStatus,
} from './types.ts';

export { TaskError } from './error.ts';

interface Options {
  path: string;
  remote?: RemoteProvider;
  stepDelay?: number;
}

interface Execution {
  taskId: string;
  abort: AbortController;
}

function updateRun(task: Task, patch: Partial<AgentRun>) {
  const run = task.runs.at(-1);
  return run?.status === 'running' ? [...task.runs.slice(0, -1), { ...run, ...patch }] : task.runs;
}

export class TaskKernel {
  readonly #store: TaskStore;
  readonly #remote?: RemoteProvider;
  readonly #stepDelay: number;
  readonly #listeners = new Set<(id: string) => void>();
  #active?: Execution;
  #scheduled = false;
  #started = false;
  #closed = false;

  constructor({ path, remote, stepDelay = 240 }: Options) {
    this.#store = new TaskStore(path);
    this.#remote = remote;
    this.#stepDelay = stepDelay;
  }

  start() {
    if (this.#started || this.#closed) return;
    for (const status of ['running', 'queued'] as const) {
      for (const task of this.#store.withStatus(status)) {
        this.#stop(task, 'paused', 'The service restarted. Resume from the saved checkpoint.');
      }
    }
    this.#started = true;
    this.#schedule();
  }

  close() {
    if (this.#closed) return;
    this.#closed = true;
    try {
      if (this.#active) this.#stop(this.get(this.#active.taskId), 'paused', 'The service stopped. Progress was saved.');
    } finally {
      this.#active?.abort.abort();
      this.#active = undefined;
      this.#listeners.clear();
      this.#store.close();
    }
  }

  config() {
    return { openai: this.#remote ? { model: this.#remote.model, destination: this.#remote.destination } : null };
  }

  get(id: string) { return this.#store.get(id); }
  list() { return this.#store.list(); }

  subscribe(listener: (id: string) => void) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(id: string) {
    for (const listener of this.#listeners) listener(id);
  }

  #write(task: Task, patch: Partial<Task>, message: string) {
    const at = Date.now();
    const updated = { ...task, ...patch, revision: task.revision + 1, updatedAt: at, events: [...task.events, { at, message }] };
    this.#store.save(updated, task.revision);
    this.#emit(updated.id);
    return updated;
  }

  #new(input: NewTask, sources: Task['sources'], parent?: Task) {
    const goal = input.goal.trim();
    const { provider, outputTokenLimit } = input;
    if (!goal || goal.length > taskLimits.goal) throw new TaskError('invalid', 'Enter a goal up to 800 characters.');
    if (!Number.isInteger(outputTokenLimit) || outputTokenLimit < taskLimits.minOutputTokens || outputTokenLimit > taskLimits.maxOutputTokens) {
      throw new TaskError('invalid', 'Use an output limit from 256 to 4,096 tokens.');
    }
    if (provider === 'openai' && !this.#remote) throw new TaskError('unavailable', 'Configure OpenAI on the local service or choose the local demo.');
    const model = provider === 'openai' ? input.model?.trim() || this.#remote?.model : undefined;
    if (model && !/^[a-z0-9][a-z0-9_.:-]{0,99}$/iu.test(model)) throw new TaskError('invalid', 'Enter a valid OpenAI model name.');
    const at = Date.now();
    const task: Task = {
      id: randomUUID(), parentId: parent?.id, goal, provider, model, outputTokenLimit,
      createdAt: at, updatedAt: at, revision: 1, sourceCount: sources.length, sources,
      status: provider === 'openai' ? 'waiting_approval' : 'queued',
      checkpoint: { step: 'context', prepared: 0 }, draft: parent?.draft ?? [], runs: [],
      events: [{ at, message: parent ? 'Forked from the saved task.' : 'Task and selected text excerpts saved locally.' }],
    };
    this.#store.insert(task);
    this.#emit(task.id);
    this.#schedule();
    return task;
  }

  create(input: NewTask, sources: SourceInput[]) { return this.#new(input, prepareSources(sources)); }

  sample() {
    return this.create({ goal: sampleGoal, provider: 'demo', outputTokenLimit: taskLimits.defaultOutputTokens }, sampleSources);
  }

  fork(id: string, input: NewTask) {
    const parent = this.get(id);
    return this.#new(input, parent.sources, parent);
  }

  approval(id: string): RemoteApproval {
    const task = this.get(id);
    if (task.status !== 'waiting_approval' || !task.model) throw new TaskError('conflict', 'This task is no longer waiting for approval.');
    if (!this.#remote) throw new TaskError('unavailable', 'OpenAI is unavailable on the local service.');
    return {
      destination: this.#remote.destination, model: task.model, revision: task.revision,
      outputTokenLimit: task.outputTokenLimit, payload: approvalPayload(task),
    };
  }

  #requireRevision(task: Task, revision?: number) {
    if (task.revision !== revision) throw new TaskError('conflict', 'The task changed. Reload it and try again.');
  }

  #readyStatus(task: Task): TaskStatus {
    return task.provider === 'openai' && task.checkpoint.step !== 'verify' ? 'waiting_approval' : 'queued';
  }

  #stop(task: Task, status: 'paused' | 'cancelled', message: string) {
    const stopped = this.#write(task, { status, runs: updateRun(task, { status, endedAt: Date.now() }) }, message);
    if (this.#active?.taskId === task.id) {
      this.#active.abort.abort();
      this.#active = undefined;
    }
    this.#schedule();
    return stopped;
  }

  command(id: string, command: TaskCommand, revision?: number) {
    const task = this.get(id);
    switch (command) {
      case 'approve': {
        this.#requireRevision(task, revision);
        this.approval(id);
        const queued = this.#write(task, { status: 'queued' }, 'Approved this attempt’s OpenAI destination and data.');
        this.#schedule();
        return queued;
      }
      case 'pause':
        if (task.status === 'running' || task.status === 'queued') return this.#stop(task, 'paused', 'Paused at the last saved checkpoint.');
        break;
      case 'cancel':
        if (['running', 'queued', 'paused', 'waiting_approval'].includes(task.status)) {
          return this.#stop(task, 'cancelled', 'Stopped this task. Saved sources and reviews remain available.');
        }
        break;
      case 'resume': {
        if (task.status !== 'paused' && task.status !== 'failed') break;
        const updated = this.#write(task, { status: this.#readyStatus(task), failure: undefined }, 'Requested a new attempt at the saved checkpoint.');
        this.#schedule();
        return updated;
      }
      case 'accept':
        this.#requireRevision(task, revision);
        if (task.status === 'review') return this.#write(task, { status: 'completed' }, 'Marked the comparison as reviewed.');
        break;
    }
    throw new TaskError('conflict', 'This action is unavailable in the current task state.');
  }

  review(id: string, revision: number, rowId: string, review: ReviewEdit) {
    const task = this.get(id);
    this.#requireRevision(task, revision);
    if (task.status !== 'review') throw new TaskError('conflict', 'Open a task ready for review to edit its draft.');
    if (!classifications.includes(review.classification) || review.note.length > taskLimits.correction) {
      throw new TaskError('invalid', 'Enter a classification and a note up to 600 characters.');
    }
    if (!task.draft.some(row => row.id === rowId)) throw new TaskError('not_found', 'Comparison row not found.');
    return this.#write(task, {
      draft: task.draft.map(row => row.id === rowId ? { ...row, review } : row),
    }, 'Saved a reviewer correction.');
  }

  continue(id: string, revision: number, followUp: string) {
    const task = this.get(id);
    this.#requireRevision(task, revision);
    if (task.status !== 'review' && task.status !== 'completed') {
      throw new TaskError('conflict', 'Open a reviewed draft before requesting a follow-up.');
    }
    const note = followUp.trim();
    if (note.length > taskLimits.followUp || (!note && !task.draft.some(row => row.review))) {
      throw new TaskError('invalid', 'Add a follow-up or save a reviewer correction first.');
    }
    const updated = this.#write(task, {
      status: task.provider === 'openai' ? 'waiting_approval' : 'queued', followUp: note,
      checkpoint: { step: 'compare', prepared: task.sources.length }, failure: undefined,
    }, 'Requested another comparison using the saved sources and reviewer corrections.');
    this.#schedule();
    return updated;
  }

  remove(id: string, revision: number) {
    const task = this.get(id);
    this.#requireRevision(task, revision);
    if (task.status === 'queued' || task.status === 'running') throw new TaskError('conflict', 'Stop the task before removing it.');
    this.#store.remove(task);
    this.#emit(id);
  }

  #schedule() {
    if (!this.#started || this.#closed || this.#active || this.#scheduled) return;
    this.#scheduled = true;
    queueMicrotask(() => {
      this.#scheduled = false;
      if (this.#closed || this.#active) return;
      try {
        const queued = this.#store.next();
        if (!queued) return;
        const execution = { taskId: queued.id, abort: new AbortController() };
        const run: AgentRun = { id: randomUUID(), startedAt: Date.now(), status: 'running' };
        const running = this.#write(queued, { status: 'running', runs: [...queued.runs, run] }, 'Agent attempt started.');
        this.#active = execution;
        void this.#run(running, execution).catch(() => {
          console.error('KnitOS could not save an agent checkpoint.');
        }).finally(() => {
          if (this.#active === execution) this.#active = undefined;
          this.#schedule();
        });
      } catch (error) {
        if (error instanceof TaskError && error.code === 'conflict') this.#schedule();
        else console.error('KnitOS could not start an agent attempt.');
      }
    });
  }

  async #run(initial: Task, execution: Execution) {
    let task = initial;
    let usage: ModelUsage | undefined;
    const signal = execution.abort.signal;
    const active = () => this.#active === execution;
    try {
      if (task.checkpoint.step === 'context') {
        for (let index = task.checkpoint.prepared; index < task.sources.length; index += 1) {
          await delay(this.#stepDelay, undefined, { signal });
          if (!active()) return;
          task = this.#write(task, { checkpoint: { step: 'context', prepared: index + 1 } }, `Prepared source ${index + 1} of ${task.sources.length}.`);
        }
        task = this.#write(task, { checkpoint: { step: 'compare', prepared: task.sources.length } }, 'Comparing the prepared excerpts.');
      }
      if (task.checkpoint.step === 'compare') {
        await delay(this.#stepDelay, undefined, { signal });
        if (!active()) return;
        let rows;
        if (task.provider === 'demo') rows = compareLocally(task);
        else {
          if (!this.#remote) throw new TaskError('unavailable', 'OpenAI is unavailable on the local service.');
          const result = await this.#remote.compare(task, signal);
          if (!active()) return;
          rows = result.rows;
          usage = result.usage;
        }
        const candidate = verifyRows(rows, task.sources);
        task = this.#write(task, {
          checkpoint: { step: 'verify', prepared: task.sources.length, candidate },
          runs: updateRun(task, { usage }),
        }, 'Source locations verified. Preparing the review table.');
      }
      await delay(this.#stepDelay, undefined, { signal });
      if (!active()) return;
      if (!task.checkpoint.candidate) throw new TaskError('invalid', 'The saved comparison is unavailable. Start a follow-up or fork the task.');
      const draft = retainReviews(task.checkpoint.candidate, task.draft);
      this.#write(task, {
        status: 'review', draft, checkpoint: { step: 'verify', prepared: task.sources.length },
        runs: updateRun(task, { status: 'completed', endedAt: Date.now(), usage }),
      }, 'Comparison ready for review.');
    } catch (error) {
      if (!active()) return;
      const message = error instanceof TaskError ? error.message : 'The agent attempt stopped unexpectedly. Try again from the saved checkpoint.';
      this.#write(task, {
        status: 'failed', failure: message,
        runs: updateRun(task, { status: 'failed', endedAt: Date.now(), usage: (error instanceof TaskError ? error.usage : undefined) ?? usage }),
      }, message);
    }
  }
}
