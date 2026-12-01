import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { EdgeRelation, GraphEdge, GraphNode, GraphSnapshot, Hyperedge, Point, PositionChange } from '@knit-os/graph-vfs/types';
import { edit, loadGraph, searchGraph, uploadFiles } from './api.ts';
import { Canvas } from './Canvas.tsx';
import type { Entity, FitRequest } from './Canvas.tsx';
import { focusedGraph, graphPositions } from './graph-view.ts';
import type { FocusTarget } from './graph-view.ts';
import { Inspector } from './Inspector.tsx';
import { Navigation } from './navigation.tsx';

type Notice = { type: 'info' | 'error'; text: string };
type SearchResult = { term: string; nodes: GraphNode[]; error?: string };
const routes = { node: '/nodes', group: '/hyperedges', edge: '/edges' } as const;

function noun(count: number, singular: string) {
  return `${count} ${singular}${count === 1 ? '' : 's'}`;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'The local workspace could not complete this action.';
}

function pickerPosition(graph: GraphSnapshot): Point {
  const positions = [...graphPositions(graph).values()];
  if (!positions.length) return { x: 64, y: 100 };
  return { x: Math.min(...positions.map(point => point.x)), y: Math.max(...positions.map(point => point.y)) + 160 };
}

export function Workspace({ compare }: { compare: (ids: string[]) => void }) {
  const [graph, setGraph] = useState<GraphSnapshot | null>(null);
  const [retry, setRetry] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState(0);
  const mutationQueue = useRef(Promise.resolve());
  const picker = useRef<HTMLInputElement>(null);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [groupName, setGroupName] = useState('');
  const [inspection, setInspection] = useState<Entity | null>(null);
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [fit, setFit] = useState<FitRequest>({});
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchResult | null>(null);
  const term = query.trim();
  const visible = useMemo(() => graph && focusedGraph(graph, focus), [graph, focus]);
  const listed = useMemo(() => new Set(graph?.nodes.map(node => node.id)), [graph]);
  const selected = useMemo(() => new Set([...marked].filter(id => listed.has(id))), [marked, listed]);
  const matches = search?.term === term ? search.nodes.filter(node => listed.has(node.id)) : [];
  const focusedName = focus?.type === 'node'
    ? graph?.nodes.find(node => node.id === focus.id)?.title
    : graph?.hyperedges.find(group => group.id === focus?.id)?.label;
  const busy = pending > 0;

  useEffect(() => {
    const abort = new AbortController();
    void loadGraph(abort.signal).then(setGraph).catch(error => {
      if (!abort.signal.aborted) setNotice({ type: 'error', text: errorText(error) });
    });
    return () => abort.abort();
  }, [retry]);

  useEffect(() => {
    if (!term || !graph) return;
    const abort = new AbortController();
    const wait = setTimeout(() => {
      void searchGraph(term, abort.signal).then(nodes => setSearch({ term, nodes })).catch(error => {
        if (!abort.signal.aborted) setSearch({ term, nodes: [], error: errorText(error) });
      });
    }, 140);
    return () => { clearTimeout(wait); abort.abort(); };
  }, [term, graph]);

  function mutate<T>(run: () => Promise<T>, done?: (result: T) => void): Promise<void> {
    setPending(count => count + 1);
    setNotice(null);
    const task = mutationQueue.current.then(async () => {
      try {
        const result = await run();
        setGraph(await loadGraph());
        done?.(result);
      } catch (error) {
        setNotice({ type: 'error', text: errorText(error) });
      } finally {
        setPending(count => count - 1);
      }
    });
    mutationQueue.current = task;
    return task;
  }

  const open = useCallback((entity: Entity) => setInspection(entity), []);
  const toggle = useCallback((id: string) => setMarked(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);

  function focusOn(target: FocusTarget) {
    setFocus(target);
    setInspection(target);
    setFit({});
    if (window.matchMedia('(max-width: 51rem)').matches) {
      document.getElementById('graph-canvas')?.scrollIntoView({ block: 'start' });
    }
  }

  function clearFocus() {
    setFocus(null);
    setFit({});
  }

  function importFiles(files: File[], position: Point) {
    if (!files.length) return;
    void mutate(() => uploadFiles(files, position), ({ nodeIds, hyperedgeId }) => {
      setFocus(null);
      setInspection(hyperedgeId ? { type: 'group', id: hyperedgeId } : { type: 'node', id: nodeIds[0] });
      setFit({ ids: hyperedgeId ? [...nodeIds, `group:${hyperedgeId}`] : nodeIds });
      setNotice({ type: 'info', text: `Imported ${noun(nodeIds.length, 'file')}${hyperedgeId ? ' into a group' : ''}.` });
    });
  }

  function createGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected.size < 2 || !groupName.trim()) return;
    const nodeIds = [...selected];
    void mutate(() => edit<Hyperedge>('/hyperedges', 'POST', { label: groupName.trim(), nodeIds }), group => {
      setGroupName('');
      setMarked(new Set());
      setFocus(null);
      setInspection({ type: 'group', id: group.id });
      setFit({ ids: [...group.nodeIds, `group:${group.id}`] });
      setNotice({ type: 'info', text: `Created a group with ${noun(group.nodeIds.length, 'node')}.` });
    });
  }

  function connect(sourceId: string, targetId: string, clearSelection = false) {
    void mutate(() => edit<GraphEdge>('/edges', 'POST', { sourceId, targetId, relation: 'references' }), edge => {
      setInspection({ type: 'edge', id: edge.id });
      if (clearSelection) setMarked(new Set());
    });
  }

  function move(positions: PositionChange[]) {
    return mutate(() => edit('/positions', 'PATCH', { positions }));
  }

  function rename(name: string) {
    if (!inspection || inspection.type === 'edge') return;
    const { type, id } = inspection;
    void mutate(() => edit(`${routes[type]}/${id}`, 'PATCH', type === 'node' ? { title: name } : { label: name }));
  }

  function changeRelation(relation: EdgeRelation) {
    if (inspection?.type === 'edge') void mutate(() => edit(`/edges/${inspection.id}`, 'PATCH', { relation }));
  }

  function replaceMembers() {
    if (inspection?.type !== 'group' || selected.size < 2) return;
    void mutate(() => edit(`/hyperedges/${inspection.id}`, 'PATCH', { nodeIds: [...selected] }), () => {
      setMarked(new Set());
      setFit({});
    });
  }

  function remove() {
    if (!inspection) return;
    const { type, id } = inspection;
    if (type === 'node' && !window.confirm('Remove this node and its workspace copy?')) return;
    void mutate(() => edit(`${routes[type]}/${id}`, 'DELETE'), () => {
      setInspection(current => current?.type === type && current.id === id ? null : current);
      setFocus(current => current?.type === type && current.id === id ? null : current);
    });
  }

  return (
    <div className="workspace-shell">
      <header className="app-header">
        <div className="wordmark"><span className="wordmark-glyph" aria-hidden="true" />KnitOS</div>
        <Navigation library />
        <div className="app-header-actions">
          <span className={`local-indicator${graph ? ' local-indicator-ready' : ''}`}>
            {graph ? 'On this device' : notice?.type === 'error' ? 'Service unavailable' : 'Connecting locally'}
          </span>
          <button className="button button-primary" disabled={!graph || busy} onClick={() => picker.current?.click()}>Import files</button>
          <input
            ref={picker} type="file" multiple hidden aria-label="Choose local files"
            onChange={event => {
              if (graph && event.currentTarget.files) importFiles(Array.from(event.currentTarget.files), pickerPosition(graph));
              event.currentTarget.value = '';
            }}
          />
        </div>
      </header>

      <main className="workspace-main">
        <div className="workspace-title">
          <div>
            <h1>Graph workspace</h1>
            {graph && <p className="workspace-count">{noun(graph.nodes.length, 'node')} · {noun(graph.hyperedges.length, 'group')}</p>}
          </div>
          {focusedName && (
            <div className="focus-bar">
              <span title={focusedName}>Focus <strong>{focusedName}</strong></span>
              <button className="button button-small" onClick={clearFocus}>Show full graph</button>
            </div>
          )}
        </div>
        {notice && (
          <div className={`notice notice-${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>
            <span>{notice.text}</span>
            {notice.type === 'error' && <button className="text-action" onClick={() => { setNotice(null); setRetry(value => value + 1); }}>Reload workspace</button>}
            {notice.type === 'info' && <button className="text-action" onClick={() => setNotice(null)}>Dismiss</button>}
          </div>
        )}

        <div className="workspace-layout">
          <Canvas graph={graph} visible={visible} marked={selected} inspection={inspection} fit={fit} ready={Boolean(graph)}
            open={open} toggle={toggle} connect={connect} move={move} drop={importFiles} />

          <aside className="workspace-sidebar" aria-label="Workspace tools">
            <section className="sidebar-section">
              <form className="search-form" onSubmit={event => { event.preventDefault(); if (matches[0]) focusOn({ type: 'node', id: matches[0].id }); }}>
                <label htmlFor="graph-search">Search workspace</label>
                <input id="graph-search" type="search" placeholder="File name or text" value={query}
                  maxLength={200} disabled={!graph} onChange={event => setQuery(event.currentTarget.value)} />
              </form>
              {term && (
                <div className="search-results" aria-label="Search results">
                  {search?.term !== term && <p role="status">Searching…</p>}
                  {search?.term === term && search.error && <p role="alert">{search.error}</p>}
                  {search?.term === term && !search.error && !matches.length && <p role="status">No matching nodes.</p>}
                  {matches.length > 0 && (
                    <ul className="sidebar-list">
                      {matches.map(node => (
                        <li key={node.id}>
                          <button className="sidebar-item" onClick={() => focusOn({ type: 'node', id: node.id })}>
                            <span>{node.title}</span><small>{node.kind === 'note' ? 'Markdown' : node.kind}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            <section className="sidebar-section" aria-labelledby="groups-heading">
              <div className="section-heading"><h2 id="groups-heading">Groups</h2><span>{graph?.hyperedges.length ?? 0}</span></div>
              {graph?.hyperedges.length ? (
                <ul className="sidebar-list">
                  {graph.hyperedges.map(group => (
                    <li key={group.id}>
                      <button className="sidebar-item" aria-pressed={focus?.type === 'group' && focus.id === group.id}
                        onClick={() => focusOn({ type: 'group', id: group.id })}>
                        <span>{group.label}</span><small>{noun(group.nodeIds.length, 'node')}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="section-hint">Select at least two nodes to create a group.</p>}
              {selected.size > 0 && (
                <div className="selection-tools">
                  <div className="section-heading">
                    <span>{noun(selected.size, 'node')} selected</span>
                    <button className="text-action" onClick={() => setMarked(new Set())}>Clear selection</button>
                  </div>
                  {selected.size >= 2 && (
                    <form className="rename-form" onSubmit={createGroup}>
                      <label htmlFor="new-group-name">New group name
                        <input id="new-group-name" value={groupName} onChange={event => setGroupName(event.currentTarget.value)} maxLength={200} required />
                      </label>
                      <button className="button button-primary button-small" disabled={busy || !groupName.trim()}>Create group</button>
                    </form>
                  )}
                  {selected.size === 2 && <button className="text-action" disabled={busy} onClick={() => { const [from, to] = selected; connect(from, to, true); }}>Link selected nodes in selection order</button>}
                  <button className="text-action compare-selected" onClick={() => compare([...selected])}>Compare selected files</button>
                </div>
              )}
            </section>

            {inspection && graph && <Inspector entity={inspection} graph={graph} busy={busy} marked={selected.size}
              onClose={() => setInspection(null)} onFocus={focusOn} onOpen={open} onRename={rename} onChangeRelation={changeRelation}
              onReplaceMembers={replaceMembers} onRemove={remove} />}
          </aside>
        </div>
      </main>
    </div>
  );
}
