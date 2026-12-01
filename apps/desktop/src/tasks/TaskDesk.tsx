import { useEffect, useRef, useState } from 'react';
import type { Task, TaskCommand, TaskSummary } from '@knit-os/kernel/types';
import { edit, request } from '../api.ts';
import { Navigation } from '../navigation.tsx';
import { TaskDetail, TaskStatusBadge, statusLabels } from './TaskDetail.tsx';

interface Props {
  selectedId?: string;
  open: (id?: string) => void;
  compose: (parent?: Task) => void;
}

type Filter = 'all' | 'attention' | 'active' | 'finished';

export function TaskDesk({ selectedId, open, compose }: Props) {
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [selected, setSelected] = useState<Task | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const reload = useRef<() => void>(() => {});

  useEffect(() => {
    let abort: AbortController;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      abort?.abort();
      const current = new AbortController();
      abort = current;
      const detail = selectedId ? request<Task>(`/tasks/${selectedId}`, { signal: current.signal }) : Promise.resolve(null);
      void Promise.allSettled([request<TaskSummary[]>('/tasks', { signal: current.signal }), detail]).then(([list, task]) => {
        if (current.signal.aborted) return;
        if (list.status === 'fulfilled') setTasks(list.value);
        setSelected(task.status === 'fulfilled' ? task.value : null);
        const failure = list.status === 'rejected' ? list.reason : task.status === 'rejected' ? task.reason : null;
        setLoadError(failure instanceof Error ? failure.message : '');
      });
    };
    load();
    reload.current = load;
    const source = new EventSource('/api/tasks/events');
    source.onopen = () => { setConnected(true); load(); };
    source.onerror = () => setConnected(false);
    source.addEventListener('change', () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; load(); }, 60);
    });
    return () => {
      source.close();
      abort?.abort();
      clearTimeout(timer);
    };
  }, [selectedId]);

  const term = query.trim().toLowerCase();
  const shown = (tasks ?? []).filter(task => {
    if (term && !`${task.goal} ${statusLabels[task.status]}`.toLowerCase().includes(term)) return false;
    if (filter === 'attention') return ['waiting_approval', 'paused', 'review', 'failed'].includes(task.status);
    if (filter === 'active') return task.status === 'running' || task.status === 'queued';
    if (filter === 'finished') return task.status === 'completed' || task.status === 'cancelled';
    return true;
  });
  const task = selected?.id === selectedId ? selected : null;

  async function perform<T>(work: () => Promise<T>, after?: (value: T) => void) {
    setBusy(true);
    setActionError('');
    try {
      const result = await work();
      after?.(result);
      reload.current();
      return true;
    } catch (failure) {
      setActionError((failure as Error).message);
      reload.current();
      return false;
    } finally { setBusy(false); }
  }

  function startSample() {
    void perform(() => edit<Task>('/tasks/sample', 'POST', {}), created => open(created.id));
  }

  function taskCommand(action: TaskCommand, revision?: number) {
    if (task) void perform(() => edit(`/tasks/${task.id}/command`, 'POST', { action, revision }));
  }

  function remove() {
    if (task && window.confirm('Remove this task and its saved excerpts?')) {
      void perform(() => edit(`/tasks/${task.id}`, 'DELETE', { revision: task.revision }), () => open());
    }
  }

  const shortcut = /Mac/u.test(navigator.userAgent) ? '⌘ K' : 'Ctrl K';

  return (
    <div className="workspace-shell task-shell">
      <header className="app-header">
        <div className="wordmark"><span className="wordmark-glyph" aria-hidden="true" />KnitOS</div>
        <Navigation library={false} />
        <div className="app-header-actions">
          <span className={`local-indicator${connected ? ' local-indicator-ready' : ''}`}>
            {connected ? 'Local service' : tasks ? 'Reconnecting' : 'Connecting locally'}
          </span>
          <button className="button button-primary new-task-button" onClick={() => compose()} aria-keyshortcuts="Meta+K Control+K">
            New task <kbd>{shortcut}</kbd>
          </button>
        </div>
      </header>

      <main className={`workspace-main task-main${selectedId ? ' task-selected' : ''}`}>
        <div className="workspace-title">
          <h1>Tasks</h1>
          {selectedId && <a className="task-back text-action" href="#tasks">← Back to tasks</a>}
          {tasks && <button className="button task-sample" disabled={busy} onClick={startSample}>Run sample comparison</button>}
        </div>
        {(loadError || actionError) && <div className="notice notice-error" role="alert">
          <span>{actionError || loadError}</span><button className="text-action" onClick={() => { setActionError(''); reload.current(); }}>Reload tasks</button>
        </div>}
        <div className="task-layout">
          <section className="task-list-panel" aria-label="Saved tasks">
            <div className="task-list-controls">
              <label className="task-field">Find a task
                <input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)} placeholder="Search by goal or status" />
              </label>
              <label className="task-field">Status
                <select value={filter} onChange={event => setFilter(event.currentTarget.value as Filter)}>
                  <option value="all">All tasks</option><option value="attention">Needs my attention</option>
                  <option value="active">Active</option><option value="finished">Finished</option>
                </select>
              </label>
            </div>
            {shown.length ? (
              <ul className="saved-tasks">
                {shown.map(item => <li key={item.id}>
                  <a className="saved-task" href={`#tasks/${item.id}`} aria-current={selectedId === item.id ? 'true' : undefined}>
                    <span className="saved-task-goal">{item.goal}</span>
                    <span className="saved-task-meta"><TaskStatusBadge status={item.status} /> <small>{item.sourceCount} {item.sourceCount === 1 ? 'source' : 'sources'}</small></span>
                  </a>
                </li>)}
              </ul>
            ) : <p className="task-muted task-list-empty">{tasks === null ? 'Loading tasks…' : tasks.length ? 'No matching tasks.' : 'Saved tasks will appear here.'}</p>}
          </section>

          {task ? <TaskDetail key={task.id} task={task} busy={busy} command={taskCommand} onFork={() => compose(task)} onRemove={remove}
            parentRevision={tasks?.find(item => item.id === task.parentId)?.revision}
            onReview={(rowId, review) => perform(() => edit(`/tasks/${task.id}/review`, 'PATCH', { rowId, revision: task.revision, ...review }))}
            onContinue={note => perform(() => edit(`/tasks/${task.id}/continue`, 'POST', { revision: task.revision, note }))} /> : (
            <section className="task-welcome" aria-labelledby="task-welcome-heading">
              <h2 id="task-welcome-heading">{selectedId ? 'Open a saved task' : tasks?.length ? 'Choose a task' : 'Compare your files'}</h2>
              <p>{selectedId ? 'Pick a task from the list to see its progress and saved draft.' : tasks?.length
                ? 'Pick up a saved draft or check which task needs your attention.'
                : 'Select local text or Markdown files, describe what to compare, and review a table linked to its source lines.'}</p>
              {!selectedId && !tasks?.length && <button className="button button-primary" onClick={() => compose()}>Compare local files</button>}
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
