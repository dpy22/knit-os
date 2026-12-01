import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { GraphNode, GraphSnapshot } from '@knit-os/graph-vfs/types';
import { taskLimits } from '@knit-os/kernel/types';
import type { ProviderId, Task } from '@knit-os/kernel/types';
import { edit, loadGraph, request, uploadFiles } from '../api.ts';

export type ComposerSelection = { sourceIds?: string[]; parent?: Task };
type Configuration = { openai: { model: string; destination: string } | null };

interface Props extends ComposerSelection {
  close: () => void;
  created: (id: string) => void;
}

function readable(node: GraphNode) {
  return node.contentRef === `knit:local/${node.id}` && (node.kind === 'note' || (node.kind === 'file' && (
    /^text\//u.test(String(node.metadata.mediaType ?? '')) || /\.(?:md|markdown|txt|csv|json|ya?ml|log)$/iu.test(String(node.metadata.name ?? node.title))
  )));
}

export function Composer({ sourceIds, parent, close, created }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [graph, setGraph] = useState<GraphSnapshot | null>(null);
  const [config, setConfig] = useState<Configuration | null>(null);
  const [goal, setGoal] = useState(parent?.goal ?? '');
  const [provider, setProvider] = useState<ProviderId>(parent?.provider ?? 'demo');
  const [model, setModel] = useState(parent?.model ?? '');
  const [budget, setBudget] = useState(String(parent?.outputTokenLimit ?? taskLimits.defaultOutputTokens));
  const [selected, setSelected] = useState<string[]>(sourceIds ?? []);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    const loadSources = parent ? Promise.resolve(null) : loadGraph(abort.signal);
    void Promise.all([request<Configuration>('/tasks/config', { signal: abort.signal }), loadSources]).then(([settings, sources]) => {
      if (abort.signal.aborted) return;
      setConfig(settings);
      setGraph(sources);
      if (sources) setSelected(previous => previous.filter(id => sources.nodes.some(node => node.id === id && readable(node))).slice(0, taskLimits.sources));
      if (!settings.openai) setProvider('demo');
    }).catch(failure => {
      if (!abort.signal.aborted) setError((failure as Error).message);
    });
    return () => abort.abort();
  }, [parent]);

  const available = graph?.nodes.filter(readable) ?? [];
  const filtered = available.filter(node => selected.includes(node.id) || node.title.toLowerCase().includes(search.trim().toLowerCase()));
  const picked = selected.filter(id => available.some(node => node.id === id));

  function toggle(id: string) {
    setSelected(previous => previous.includes(id) ? previous.filter(item => item !== id)
      : previous.length < taskLimits.sources ? [...previous, id] : previous);
  }

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setBusy(true);
    setError('');
    try {
      const y = (graph?.nodes ?? []).reduce((bottom, node) => Math.max(bottom, node.position?.y ?? 0), 0) + 140;
      const imported = await uploadFiles(files, { x: 64, y });
      const next = await loadGraph();
      setGraph(next);
      const ids = imported.nodeIds.filter(id => next.nodes.some(node => node.id === id && readable(node)));
      setSelected(previous => [...new Set([...previous, ...ids])].slice(0, taskLimits.sources));
      if (ids.length !== imported.nodeIds.length) setError('Select imported text or Markdown files for this comparison. Other files appear in Library.');
    } catch (failure) {
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !goal.trim() || (!parent && !picked.length)) return;
    setBusy(true);
    setError('');
    try {
      const input = { goal: goal.trim(), provider, model: provider === 'openai' ? model.trim() || undefined : undefined,
        outputTokenLimit: provider === 'openai' ? Number(budget) : taskLimits.defaultOutputTokens };
      const task = parent ? await edit<Task>(`/tasks/${parent.id}/fork`, 'POST', input)
        : await edit<Task>('/tasks', 'POST', { ...input, sourceIds: picked });
      created(task.id);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog className="task-dialog" ref={dialog} aria-labelledby="composer-title" onCancel={event => { event.preventDefault(); close(); }}>
      <form onSubmit={event => { void submit(event); }}>
        <div className="task-section-heading">
          <h2 id="composer-title">{parent ? 'Fork task' : 'New comparison task'}</h2>
          <button type="button" className="text-action" onClick={close}>Close</button>
        </div>
        <label className="task-field">Goal
          <textarea autoFocus value={goal} rows={3} maxLength={taskLimits.goal} required
            onChange={event => setGoal(event.currentTarget.value)} placeholder="Compare the reported results and show the source for each value." />
        </label>

        {parent ? (
          <p className="task-muted">This fork starts with {parent.sourceCount} saved source excerpts and the parent’s reviewed rows.</p>
        ) : (
          <fieldset className="composer-sources">
            <legend>Sources</legend>
            <div className="task-section-heading">
              <label className="task-field source-search">Find imported files
                <input type="search" value={search} onChange={event => setSearch(event.currentTarget.value)} />
              </label>
              <button type="button" className="button" disabled={busy} onClick={() => upload.current?.click()}>Add files</button>
              <input ref={upload} type="file" hidden multiple aria-label="Add comparison files" accept="text/*,.md,.markdown,.json,.yaml,.yml,.log"
                onChange={event => { void addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ''; }} />
            </div>
            {filtered.length ? (
              <div className="source-options">
                {filtered.map(node => (
                  <label key={node.id}>
                    <input type="checkbox" checked={selected.includes(node.id)} disabled={!selected.includes(node.id) && picked.length >= taskLimits.sources}
                      onChange={() => toggle(node.id)} />
                    <span title={node.title}>{node.title}</span>
                  </label>
                ))}
              </div>
            ) : <p className="task-muted">{graph ? 'Add a text or Markdown file to select it here.' : 'Loading local files…'}</p>}
            <p className="task-muted">{picked.length} of {taskLimits.sources} sources selected. The task keeps a local copy of each selected excerpt.</p>
          </fieldset>
        )}

        <label className="task-field">Execution
          <select value={provider} onChange={event => setProvider(event.currentTarget.value === 'openai' ? 'openai' : 'demo')}>
            <option value="demo">Local demo</option>
            <option value="openai" disabled={!config?.openai}>OpenAI{config?.openai ? '' : ' (setup required)'}</option>
          </select>
        </label>
        {provider === 'openai' ? (
          <div className="provider-fields">
            <label className="task-field">Model
              <input value={model} placeholder={config?.openai?.model} maxLength={100} onChange={event => setModel(event.currentTarget.value)} />
            </label>
            <label className="task-field">Output token limit
              <input value={budget} type="number" min={taskLimits.minOutputTokens} max={taskLimits.maxOutputTokens} required
                onChange={event => setBudget(event.currentTarget.value)} />
            </label>
          </div>
        ) : <p className="task-muted">Runs on this device. Compares labeled fields and quotes their exact source lines.</p>}
        {error && <p role="alert" className="task-error">{error}</p>}
        <div className="task-actions">
          <button className="button button-primary" disabled={!config || busy || !goal.trim() || (!parent && !picked.length)}>
            {busy ? 'Saving…' : parent ? 'Create fork' : 'Create task'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
