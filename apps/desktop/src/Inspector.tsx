import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { edgeRelations } from '@knit-os/graph-vfs/types';
import type { EdgeRelation, GraphNode, GraphSnapshot, TextPreview } from '@knit-os/graph-vfs/types';
import { readPreview } from './api.ts';
import type { Entity } from './Canvas.tsx';
import type { FocusTarget } from './graph-view.ts';

interface Props {
  entity: Entity;
  graph: GraphSnapshot;
  busy: boolean;
  marked: number;
  onClose: () => void;
  onFocus: (entity: FocusTarget) => void;
  onOpen: (entity: Entity) => void;
  onRename: (name: string) => void;
  onChangeRelation: (relation: EdgeRelation) => void;
  onReplaceMembers: () => void;
  onRemove: () => void;
}

function RenameForm({ name, field, busy, save }: { name: string; field: string; busy: boolean; save: (name: string) => void }) {
  const [draft, setDraft] = useState(name);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.trim() && draft.trim() !== name) save(draft.trim());
  }
  return (
    <form className="rename-form" onSubmit={submit}>
      <label>
        {field}
        <input value={draft} onChange={event => setDraft(event.currentTarget.value)} maxLength={200} required />
      </label>
      <button className="button button-small" disabled={busy || !draft.trim() || draft.trim() === name}>Save name</button>
    </form>
  );
}

function DocumentPreview({ document }: { document: GraphNode }) {
  const [preview, setPreview] = useState<TextPreview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    void readPreview(document.id, abort.signal).then(setPreview).catch(failure => {
      if (!abort.signal.aborted) setError((failure as Error).message);
    });
    return () => abort.abort();
  }, [document.id]);

  const size = document.metadata.size;
  return (
    <div className="document-preview">
      <div className="preview-heading">
        <h3>File preview</h3>
        {typeof size === 'number' && <span>{size.toLocaleString()} bytes</span>}
      </div>
      {error && <p role="alert">{error}</p>}
      {!error && !preview && <p role="status">Loading preview…</p>}
      {preview?.text === null && <p>Save a copy to open the original.</p>}
      {preview?.text === '' && <p>This file is empty.</p>}
      {preview?.text && <pre tabIndex={0}>{preview.text}</pre>}
      {preview?.truncated && <p>The preview shows the first 16,000 characters.</p>}
      <a className="text-action" href={`/api/nodes/${document.id}/download`} download>Save a copy</a>
    </div>
  );
}

export function Inspector(props: Props) {
  const { entity, graph, busy, marked, onClose, onFocus, onOpen, onRename, onChangeRelation, onReplaceMembers, onRemove } = props;
  const node = entity.type === 'node' ? graph.nodes.find(item => item.id === entity.id) : undefined;
  const group = entity.type === 'group' ? graph.hyperedges.find(item => item.id === entity.id) : undefined;
  const edge = entity.type === 'edge' ? graph.edges.find(item => item.id === entity.id) : undefined;
  const titles = new Map(graph.nodes.map(item => [item.id, item.title]));
  if (!node && !group && !edge) return null;

  return (
    <section className="sidebar-section inspector" aria-labelledby="inspector-title">
      <div className="section-heading">
        <h2 id="inspector-title">{node ? 'Node details' : group ? 'Group details' : 'Relationship'}</h2>
        <button className="text-action" onClick={onClose}>Close</button>
      </div>
      {node && (
        <>
          <RenameForm key={`${node.id}:${node.title}`} name={node.title} field="Node name" busy={busy} save={onRename} />
          {node.contentRef === `knit:local/${node.id}` && <DocumentPreview key={node.id} document={node} />}
          <div className="inspector-actions">
            <button className="button button-small" onClick={() => onFocus({ type: 'node', id: node.id })}>Focus neighborhood</button>
            <button className="text-action danger" disabled={busy} onClick={onRemove}>Remove node</button>
          </div>
        </>
      )}
      {group && (
        <>
          <RenameForm key={`${group.id}:${group.label}`} name={group.label} field="Group name" busy={busy} save={onRename} />
          <ul className="members-list" aria-label="Group members">
            {group.nodeIds.map(id => (
              <li key={id}><button className="text-action" onClick={() => onOpen({ type: 'node', id })}>{titles.get(id)}</button></li>
            ))}
          </ul>
          <div className="inspector-actions">
            <button className="button button-small" onClick={() => onFocus({ type: 'group', id: group.id })}>Focus group</button>
            {marked >= 2 && <button className="button button-small" disabled={busy} onClick={onReplaceMembers}>Use selected nodes</button>}
            <button className="text-action danger" disabled={busy} onClick={onRemove}>Remove group</button>
          </div>
        </>
      )}
      {edge && (
        <>
          <p className="relationship-endpoints"><strong>{titles.get(edge.sourceId)}</strong> to <strong>{titles.get(edge.targetId)}</strong></p>
          <label className="relationship-label" htmlFor="edge-relation">
            Type
          </label>
          <select id="edge-relation" className="relationship-select" value={edge.relation} disabled={busy}
            onChange={event => onChangeRelation(event.currentTarget.value as EdgeRelation)}>
            {edgeRelations.map(relation => <option key={relation} value={relation}>{relation.replaceAll('_', ' ')}</option>)}
          </select>
          <button className="text-action danger" disabled={busy} onClick={onRemove}>Remove relationship</button>
        </>
      )}
    </section>
  );
}
