import { lazy, Suspense, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { taskLimits } from '@knit-os/kernel/types';
import type { ComparisonRow, RemoteApproval, ReviewEdit, Task, TaskCommand, TaskStatus } from '@knit-os/kernel/types';
import { request } from '../api.ts';
import { Draft, classificationLabels } from './Draft.tsx';

const Relationships = lazy(() => import('./RelationshipView.tsx'));

export const statusLabels: Record<TaskStatus, string> = {
  queued: 'Queued', running: 'Running', waiting_approval: 'Needs approval', paused: 'Paused',
  review: 'Ready to review', completed: 'Reviewed', failed: 'Needs attention', cancelled: 'Stopped',
};

export function TaskStatusBadge({ status }: { status: TaskStatus }) {
  return <span className={`task-status task-status-${status}`}>{statusLabels[status]}</span>;
}

interface Props {
  task: Task;
  busy: boolean;
  parentRevision?: number;
  command: (action: TaskCommand, revision?: number) => void;
  onReview: (rowId: string, edit: ReviewEdit) => Promise<boolean>;
  onContinue: (note: string) => Promise<boolean>;
  onFork: () => void;
  onRemove: () => void;
}

function Approval({ task, busy, approve }: { task: Task; busy: boolean; approve: (revision: number) => void }) {
  const [approval, setApproval] = useState<RemoteApproval | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    void request<RemoteApproval>(`/tasks/${task.id}/approval`, { signal: abort.signal }).then(value => {
      if (!abort.signal.aborted) setApproval(value);
    }).catch(failure => { if (!abort.signal.aborted) setError((failure as Error).message); });
    return () => abort.abort();
  }, [task.id, task.revision]);

  return (
    <section className="task-panel task-approval" aria-labelledby="approval-heading">
      <h3 id="approval-heading">Review the OpenAI request</h3>
      {error && <p role="alert" className="task-error">{error}</p>}
      {!approval && !error && <p role="status" className="task-muted">Loading the request…</p>}
      {approval && approval.revision === task.revision && (
        <>
          <dl className="approval-details">
            <div><dt>Destination</dt><dd>{approval.destination}</dd></div>
            <div><dt>Model</dt><dd>{approval.model}</dd></div>
            <div><dt>Output token limit</dt><dd>{approval.outputTokenLimit.toLocaleString()}</dd></div>
          </dl>
          <p>The request contains the goal, selected text excerpts, any follow-up, and saved reviewer corrections. It uses your configured API account.</p>
          <details className="approval-payload">
            <summary>Show exact text to send</summary>
            <pre tabIndex={0}>{approval.payload}</pre>
          </details>
          <button className="button button-primary" disabled={busy} onClick={() => approve(approval.revision)}>Send to OpenAI</button>
        </>
      )}
    </section>
  );
}

function Progress({ task }: { task: Task }) {
  const steps = [
    { label: 'Prepare sources', detail: `${task.checkpoint.prepared} of ${task.sourceCount} prepared`, done: task.checkpoint.step !== 'context' },
    { label: 'Compare the excerpts', detail: task.provider === 'demo' ? 'Local demo' : task.model ?? 'OpenAI', done: task.checkpoint.step === 'verify' },
    { label: 'Open the review draft', detail: task.draft.length ? `${task.draft.length} topics in saved draft` : 'Source lines are checked before review',
      done: task.status === 'review' || task.status === 'completed' },
  ];
  return (
    <ol className="task-progress" aria-label="Task progress">
      {steps.map((step, index) => <li key={step.label} className={step.done ? 'step-done' : undefined}>
        <span className="step-mark" aria-hidden="true">{index + 1}</span>
        <div><strong>{step.label}</strong><small>{step.detail}</small></div>
      </li>)}
    </ol>
  );
}

function BranchComparison({ task, parentRevision }: { task: Task; parentRevision?: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const [parent, setParent] = useState<Task | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isOpen || !task.parentId) return;
    const abort = new AbortController();
    void request<Task>(`/tasks/${task.parentId}`, { signal: abort.signal }).then(value => {
      if (!abort.signal.aborted) { setParent(value); setError(''); }
    }).catch(failure => { if (!abort.signal.aborted) setError((failure as Error).message); });
    return () => abort.abort();
  }, [isOpen, task.parentId, parentRevision]);

  function values(row?: ComparisonRow) {
    if (!row) return <span className="task-muted">Missing</span>;
    return <><strong>{classificationLabels[row.review?.classification ?? row.classification]}</strong>
      <ul>{row.cells.map(cell => <li key={cell.sourceId}>{cell.value} <small>· {cell.sourceId} line {cell.line}</small></li>)}</ul></>;
  }
  const topics = new Map([...(parent?.draft ?? []), ...task.draft].map(row => [row.id, row.label]));

  return (
    <details className="task-panel task-disclosure" onToggle={event => setIsOpen(event.currentTarget.open)}>
      <summary>Compare with parent</summary>
      {error ? <p role="status" className="task-muted">{error}</p> : parent ? (
        <>
          <p className="task-muted">Both drafts cite the same saved excerpts. <a className="text-action" href={`#tasks/${parent.id}`}>Open parent task</a></p>
          <div className="task-table-wrap" tabIndex={0} aria-label="Branch comparison table, scroll to see both drafts">
            <table className="task-table branch-table">
              <thead><tr><th scope="col">Topic</th><th scope="col">Parent · {parent.model || 'Local demo'}</th><th scope="col">This fork · {task.model || 'Local demo'}</th></tr></thead>
              <tbody>
                {[...topics].map(([id, topic]) => <tr key={id}><th scope="row">{topic}</th>
                  <td>{values(parent.draft.find(row => row.id === id))}</td><td>{values(task.draft.find(row => row.id === id))}</td></tr>)}
              </tbody>
            </table>
          </div>
          {!topics.size && <p className="task-muted">Drafts appear after a comparison reaches review.</p>}
        </>
      ) : <p role="status" className="task-muted">Loading the parent draft…</p>}
    </details>
  );
}

export function TaskDetail({ task, busy, parentRevision, command, onReview, onContinue, onFork, onRemove }: Props) {
  const [followUp, setFollowUp] = useState('');
  const [showRelationships, setShowRelationships] = useState(false);
  const active = task.status === 'running' || task.status === 'queued';
  const stopped = task.status === 'paused' || task.status === 'waiting_approval';
  const hasFinishedDraft = task.status === 'review' || task.status === 'completed';
  const usage = task.runs.reduce((total, run) => ({
    input: total.input + (run.usage?.inputTokens ?? 0), output: total.output + (run.usage?.outputTokens ?? 0),
    receipts: total.receipts + (run.usage ? 1 : 0),
  }), { input: 0, output: 0, receipts: 0 });

  async function continueTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await onContinue(followUp.trim())) setFollowUp('');
  }

  return (
    <article className="task-detail" aria-labelledby="task-goal">
      <header className="task-detail-header">
        <div className="task-section-heading">
          <span role="status"><TaskStatusBadge status={task.status} /></span>
          <span className="task-muted">{task.provider === 'demo' ? 'Local demo' : task.model}</span>
        </div>
        <h2 id="task-goal">{task.goal}</h2>
        {task.followUp && <p className="task-follow-up">{task.followUp}</p>}
        <div className="task-actions">
          {active && <button className="button" disabled={busy} onClick={() => command('pause')}>Pause</button>}
          {task.status === 'paused' && <button className="button button-primary" disabled={busy} onClick={() => command('resume')}>Resume</button>}
          {task.status === 'failed' && <button className="button button-primary" disabled={busy} onClick={() => command('resume')}>Retry from checkpoint</button>}
          {(active || stopped) && <button className="button" disabled={busy} onClick={() => command('cancel')}>Stop</button>}
          {task.status === 'review' && <button className="button button-primary" disabled={busy} onClick={() => command('accept', task.revision)}>Mark reviewed</button>}
          <button className="button" disabled={busy} onClick={onFork}>Fork</button>
        </div>
      </header>

      {task.failure && <p role="alert" className="task-error">{task.failure}</p>}
      {task.status === 'waiting_approval' && <Approval key={task.revision} task={task} busy={busy} approve={revision => command('approve', revision)} />}
      {!hasFinishedDraft && <Progress task={task} />}
      <Draft task={task} busy={busy} save={onReview} />
      {hasFinishedDraft && (
        <form className="task-panel follow-up-form" onSubmit={event => { void continueTask(event); }}>
          <label className="task-field">Follow-up
            <textarea rows={2} value={followUp} maxLength={taskLimits.followUp} placeholder="Focus on the score and its evaluation split."
              onChange={event => setFollowUp(event.currentTarget.value)} />
          </label>
          <button className="button" disabled={busy || (!followUp.trim() && !task.draft.some(row => row.review))}>Continue task</button>
        </form>
      )}
      {task.parentId && <BranchComparison task={task} parentRevision={parentRevision} />}

      <details className="task-panel task-disclosure" onToggle={event => setShowRelationships(event.currentTarget.open)}>
        <summary>Relationships</summary>
        {showRelationships && <Suspense fallback={<p className="task-muted">Loading relationships…</p>}><Relationships task={task} /></Suspense>}
      </details>
      <details className="task-panel task-disclosure">
        <summary>Run history &amp; usage</summary>
        <p className="task-muted">{task.provider === 'demo' ? 'Local demo · 0 model tokens'
          : `${usage.input.toLocaleString()} input · ${usage.output.toLocaleString()} output tokens from ${usage.receipts} usage ${usage.receipts === 1 ? 'receipt' : 'receipts'}. Limit ${task.outputTokenLimit.toLocaleString()} output tokens per request.`}</p>
        {task.runs.length > 0 && <ol className="task-history" aria-label="Agent attempts">
          {task.runs.map(run => <li key={run.id}><strong>{run.status}</strong> · {new Date(run.startedAt).toLocaleString()}
            {run.usage && ` · ${run.usage.inputTokens} input / ${run.usage.outputTokens} output`}</li>)}
        </ol>}
        <ol className="task-history" aria-label="Task events">
          {task.events.map((event, index) => <li key={index}><time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleTimeString()}</time> <span>{event.message}</span></li>)}
        </ol>
        {!active && <button className="text-action danger" disabled={busy} onClick={onRemove}>Remove saved task</button>}
      </details>
    </article>
  );
}
