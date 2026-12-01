import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { classifications, taskLimits } from '@knit-os/kernel/types';
import type { Classification, ComparisonRow, ReviewEdit, Task } from '@knit-os/kernel/types';

export const classificationLabels: Record<Classification, string> = {
  match: 'Match', different: 'Values differ', incomplete: 'Missing values',
};

function escapeCell(value: string) {
  return value.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/[\\|`]/gu, match => `\\${match}`).replace(/[\r\n]+/gu, ' ');
}

function exportDraft(task: Task) {
  const header = ['Topic', ...task.sources.map(source => source.title), 'Assessment', 'Reviewer note'];
  const lines = task.draft.map(row => [
    row.label,
    ...task.sources.map(source => {
      const cell = row.cells.find(candidate => candidate.sourceId === source.id);
      return cell ? `${cell.value} (line ${cell.line})` : 'Missing';
    }),
    classificationLabels[row.review?.classification ?? row.classification], row.review?.note ?? '',
  ]);
  const table = [header, header.map(() => '---'), ...lines].map(row => `| ${row.map(escapeCell).join(' | ')} |`).join('\n');
  const file = URL.createObjectURL(new Blob([`# Source comparison\n\n${escapeCell(task.goal)}\n\n${table}\n`], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = file;
  link.download = 'knitos-comparison.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(file), 1000);
}

function RowEditor({ row, save, close, busy }: {
  row: ComparisonRow; busy: boolean; save: (rowId: string, edit: ReviewEdit) => Promise<boolean>; close: () => void;
}) {
  const [classification, setClassification] = useState(row.review?.classification ?? row.classification);
  const [note, setNote] = useState(row.review?.note ?? '');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await save(row.id, { classification, note: note.trim() })) close();
  }

  return (
    <form className="task-edit-row" onSubmit={event => { void submit(event); }} aria-label={`Review ${row.label}`}>
      <div className="task-section-heading"><h4>Review {row.label}</h4><button type="button" className="text-action" onClick={close}>Close</button></div>
      <label className="task-field">Classification
        <select value={classification} onChange={event => setClassification(event.currentTarget.value as Classification)}>
          {classifications.map(value => <option value={value} key={value}>{classificationLabels[value]}</option>)}
        </select>
      </label>
      <label className="task-field">Reviewer note
        <textarea rows={2} value={note} maxLength={taskLimits.correction} onChange={event => setNote(event.currentTarget.value)} />
      </label>
      <button className="button button-primary button-small" disabled={busy}>Save correction</button>
    </form>
  );
}

interface Props {
  task: Task;
  busy: boolean;
  save: (rowId: string, edit: ReviewEdit) => Promise<boolean>;
}

export function Draft({ task, busy, save }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [reading, setReading] = useState<{ sourceId: string; line?: number } | null>(null);
  const evidence = useRef<HTMLElement>(null);
  const row = task.status === 'review' ? task.draft.find(item => item.id === editing) : undefined;
  const source = task.sources.find(item => item.id === reading?.sourceId);
  const line = reading?.line;
  const start = line ? Math.max(0, line - 4) : 0;
  const end = line ? line + 3 : source?.lines.length;

  useEffect(() => { if (reading) evidence.current?.scrollIntoView({ block: 'nearest' }); }, [reading]);

  return (
    <section className="task-panel task-comparison" aria-labelledby="draft-heading">
      <div className="task-section-heading">
        <h3 id="draft-heading">{task.draft.length ? 'Comparison draft' : 'Saved sources'}</h3>
        {task.draft.length > 0 && <button className="text-action" onClick={() => exportDraft(task)}>Download Markdown</button>}
      </div>
      {task.draft.length > 0 && (
        <div className="task-table-wrap" role="region" tabIndex={0} aria-label="Comparison table, scroll to see all sources">
          <table className="task-table">
            <thead><tr><th scope="col">Topic</th>{task.sources.map(item => <th scope="col" key={item.id}>{item.title}</th>)}<th scope="col">Assessment</th></tr></thead>
            <tbody>
              {task.draft.map(item => (
                <tr key={item.id}>
                  <th scope="row">{item.label}</th>
                  {task.sources.map(source => {
                    const cell = item.cells.find(value => value.sourceId === source.id);
                    return <td key={source.id}>{cell ? (
                      <button className="citation" aria-label={`${source.title} line ${cell.line}: ${cell.value}`}
                        onClick={() => setReading({ sourceId: source.id, line: cell.line })}>
                        <span>{cell.value}</span><small>Line {cell.line}</small>
                      </button>
                    ) : <span className="task-muted">Missing</span>}</td>;
                  })}
                  <td>
                    <span className={`assessment assessment-${item.review?.classification ?? item.classification}`}>{classificationLabels[item.review?.classification ?? item.classification]}</span>
                    {item.review && <small className="reviewer-note">{item.review.note || 'Reviewed'}</small>}
                    {task.status === 'review' && <button className="text-action row-edit" onClick={() => setEditing(item.id)} aria-label={`Edit ${item.label}`}>Edit</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {row && <RowEditor key={row.id} row={row} busy={busy} save={save} close={() => setEditing(null)} />}

      <div className="task-source-list">
        {task.draft.length > 0 && <h4>Saved sources</h4>}
        <ul>
          {task.sources.map(item => <li key={item.id}><button className="text-action" onClick={() => setReading({ sourceId: item.id })}>{item.title}</button>
            {item.truncated && <small>Excerpt</small>}</li>)}
        </ul>
      </div>
      {source && (
        <section ref={evidence} className="task-evidence" aria-labelledby="evidence-heading">
          <div className="task-section-heading">
            <h4 id="evidence-heading">{source.title}{line ? ` · Line ${line}` : ''}</h4>
            <button className="text-action" onClick={() => setReading(null)}>Close source</button>
          </div>
          <ol start={start + 1} tabIndex={0} aria-label="Saved text lines">
            {source.lines.slice(start, end).map((text, index) => <li key={start + index} className={line === start + index + 1 ? 'cited-line' : undefined}>{text || ' '}</li>)}
          </ol>
        </section>
      )}
    </section>
  );
}
