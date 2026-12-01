import { DatabaseSync } from 'node:sqlite';
import { TaskError } from './error.ts';
import type { Task, TaskStatus, TaskSummary } from './types.ts';

type TaskRow = { payload: string };

export class TaskStore {
  readonly #db: DatabaseSync;

  constructor(path: string) {
    this.#db = new DatabaseSync(path);
    try {
      this.#db.exec(`
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS kernel_tasks (
          id TEXT PRIMARY KEY NOT NULL,
          status TEXT NOT NULL,
          revision INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          payload TEXT NOT NULL CHECK (json_valid(payload))
        ) STRICT;
        CREATE INDEX IF NOT EXISTS kernel_tasks_queue ON kernel_tasks(status, updated_at);
      `);
    } catch (error) {
      this.#db.close();
      throw error;
    }
  }

  close() { this.#db.close(); }

  get(id: string): Task {
    const row = this.#db.prepare('SELECT payload FROM kernel_tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!row) throw new TaskError('not_found', 'Task not found.');
    return JSON.parse(row.payload) as Task;
  }

  list(): TaskSummary[] {
    const rows = this.#db.prepare(`
      SELECT json_remove(payload, '$.sources', '$.checkpoint', '$.draft', '$.followUp', '$.runs', '$.events', '$.failure') AS payload
      FROM kernel_tasks ORDER BY updated_at DESC, id
    `).all() as TaskRow[];
    return rows.map(row => JSON.parse(row.payload) as TaskSummary);
  }

  withStatus(status: TaskStatus): Task[] {
    const rows = this.#db.prepare('SELECT payload FROM kernel_tasks WHERE status = ? ORDER BY updated_at, rowid').all(status) as TaskRow[];
    return rows.map(row => JSON.parse(row.payload) as Task);
  }

  next(): Task | undefined {
    const row = this.#db.prepare("SELECT payload FROM kernel_tasks WHERE status = 'queued' ORDER BY updated_at, rowid LIMIT 1").get() as TaskRow | undefined;
    return row && JSON.parse(row.payload) as Task;
  }

  insert(task: Task) {
    this.#db.prepare('INSERT INTO kernel_tasks (id, status, revision, updated_at, payload) VALUES (?, ?, ?, ?, ?)')
      .run(task.id, task.status, task.revision, task.updatedAt, JSON.stringify(task));
  }

  save(task: Task, previousRevision: number) {
    const result = this.#db.prepare(`
      UPDATE kernel_tasks SET status = ?, revision = ?, updated_at = ?, payload = ? WHERE id = ? AND revision = ?
    `).run(task.status, task.revision, task.updatedAt, JSON.stringify(task), task.id, previousRevision);
    if (!result.changes) throw new TaskError('conflict', 'The task changed. Reload it and try again.');
  }

  remove(task: Task) {
    if (!this.#db.prepare('DELETE FROM kernel_tasks WHERE id = ? AND revision = ?').run(task.id, task.revision).changes) {
      throw new TaskError('conflict', 'The task changed. Reload it and try again.');
    }
  }
}
