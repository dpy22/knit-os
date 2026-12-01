import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { TaskKernel } from '../src/scheduler.ts';
import { openAiProvider } from '../src/openai.ts';
import { prepareSources, verifyRows } from '../src/compare.ts';
import type { CandidateRow, ModelUsage, SourceInput, Task } from '../src/types.ts';

const fixtures: SourceInput[] = [
  { title: 'Local example A.md', text: '# A\nCount: 12\nSplit: held-out', nodeId: 'local-ref-A' },
  { title: 'Local example B.md', text: '# B\nCount: 14\nSplit: validation', nodeId: 'local-ref-B' },
];
const localInput = { goal: 'Compare count and split', provider: 'demo', outputTokenLimit: 1500 } as const;
const remoteInput = { ...localInput, provider: 'openai', model: 'fixture-model' } as const;
const rows: CandidateRow[] = [{ label: 'Count', cells: [{ sourceId: 'S1', line: 2, value: '12' }, { sourceId: 'S2', line: 2, value: '14' }] }];
const usage: ModelUsage = { inputTokens: 112, outputTokens: 39 };

async function until(kernel: TaskKernel, id: string, predicate: (task: Task) => boolean) {
  for (let check = 0; check < 400; check += 1) {
    const task = kernel.get(id);
    if (predicate(task)) return task;
    await delay(5);
  }
  throw new Error(`Timed out waiting for a task state. Last state ${kernel.get(id).status}.`);
}

test('the local sample compares actual source values and preserves human decisions on a follow-up', async t => {
  const kernel = new TaskKernel({ path: ':memory:', stepDelay: 0 });
  kernel.start();
  t.after(() => kernel.close());
  const created = kernel.sample();
  const completed = await until(kernel, created.id, task => task.status === 'review');
  const score = completed.draft.find(row => row.label === 'Reported score');
  assert.ok(score);
  assert.deepEqual(score.cells.map(cell => [cell.value, cell.line]), [['0.81', 4], ['0.86', 4], ['0.84', 4]]);
  assert.equal(score.classification, 'different');
  assert.ok(!('sources' in kernel.list()[0]));
  const edited = kernel.review(created.id, completed.revision, score.id, { classification: 'incomplete', note: 'Splits must be reconciled.' });
  assert.throws(() => kernel.review(created.id, completed.revision, score.id, { classification: 'match', note: '' }), { code: 'conflict' });
  kernel.continue(created.id, edited.revision, 'Focus on evaluation split.');
  const reviewed = await until(kernel, created.id, task => task.status === 'review' && task.runs.length === 2);
  assert.deepEqual(reviewed.draft.map(row => row.label), ['Evaluation split', 'Reported score']);
  assert.equal(reviewed.draft.find(row => row.id === score.id)?.review?.note, 'Splits must be reconciled.');
  assert.equal(reviewed.events.filter(event => /^Prepared source/u.test(event.message)).length, 3);
  assert.equal(kernel.command(created.id, 'accept', reviewed.revision).status, 'completed');
});

test('pause and restart preserve the prepared sources and record distinct attempts', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'knitos-kernel-'));
  const path = join(dir, 'workspace.sqlite');
  const first = new TaskKernel({ path, stepDelay: 55 });
  let reopened: TaskKernel | undefined;
  t.after(() => { first.close(); reopened?.close(); rmSync(dir, { recursive: true, force: true }); });
  first.start();
  const task = first.create(localInput, fixtures);
  await until(first, task.id, item => item.checkpoint.prepared === 1);
  const paused = first.command(task.id, 'pause');
  assert.equal(paused.status, 'paused');
  const queued = first.create(localInput, fixtures);
  first.close();
  reopened = new TaskKernel({ path, stepDelay: 0 });
  reopened.start();
  assert.equal(reopened.get(task.id).checkpoint.prepared, 1);
  assert.equal(reopened.get(queued.id).status, 'paused');
  reopened.command(task.id, 'resume');
  const result = await until(reopened, task.id, item => item.status === 'review');
  assert.deepEqual(result.runs.map(run => run.status), ['paused', 'completed']);
  assert.equal(result.events.filter(event => /Prepared source 1/u.test(event.message)).length, 1);
});

test('a fork has independent state and resolves a different goal over the same excerpts', async t => {
  const kernel = new TaskKernel({ path: ':memory:', stepDelay: 0 });
  kernel.start();
  t.after(() => kernel.close());
  const first = kernel.create(localInput, fixtures);
  const parent = await until(kernel, first.id, task => task.status === 'review');
  const fork = kernel.fork(parent.id, { ...localInput, goal: 'Compare only split' });
  const branch = await until(kernel, fork.id, task => task.status === 'review');
  assert.equal(branch.parentId, parent.id);
  assert.deepEqual(branch.sources, parent.sources);
  assert.deepEqual(branch.draft.map(row => row.label), ['Split']);
  assert.deepEqual(kernel.get(parent.id), parent);
  kernel.remove(fork.id, branch.revision);
  assert.throws(() => kernel.get(fork.id), { code: 'not_found' });
  assert.deepEqual(kernel.get(parent.id), parent);
});

test('a remote call requires exact-revision approval, uses the visible payload, and records reported tokens', async t => {
  const calls: Array<{ url: string; body: Record<string, unknown>; redirect?: RequestRedirect }> = [];
  const remote = openAiProvider('fixture-token', 'fixture-default', async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(String(options?.body)), redirect: options?.redirect });
    return Response.json({ status: 'completed', usage: { input_tokens: usage.inputTokens, output_tokens: usage.outputTokens }, output: [
      { type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ rows }) }] },
    ] });
  });
  const kernel = new TaskKernel({ path: ':memory:', remote, stepDelay: 0 });
  kernel.start();
  t.after(() => kernel.close());
  const task = kernel.create(remoteInput, fixtures);
  assert.equal(task.status, 'waiting_approval');
  await delay(15);
  assert.equal(calls.length, 0);
  const approval = kernel.approval(task.id);
  assert.equal(approval.model, 'fixture-model');
  assert.doesNotMatch(approval.payload, /Local example|local-ref|fixture-token/u);
  assert.throws(() => kernel.command(task.id, 'approve', approval.revision + 1), { code: 'conflict' });
  kernel.command(task.id, 'approve', approval.revision);
  const ready = await until(kernel, task.id, item => item.status === 'review');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, approval.destination);
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].body.input, approval.payload);
  assert.equal(calls[0].body.store, false);
  assert.deepEqual(calls[0].body.tools, []);
  assert.equal(calls[0].body.max_output_tokens, approval.outputTokenLimit);
  assert.deepEqual(ready.runs[0].usage, usage);
});

test('a late remote response after pause cannot replace the draft or authorize a retry', async t => {
  let calls = 0;
  const gate = Promise.withResolvers<{ rows: CandidateRow[]; usage: ModelUsage }>();
  const started = Promise.withResolvers<AbortSignal>();
  const kernel = new TaskKernel({ path: ':memory:', stepDelay: 0, remote: {
    model: 'fixture-default', destination: 'https://api.openai.com/v1/responses',
    async compare(_task, signal) { calls += 1; started.resolve(signal); return gate.promise; },
  } });
  kernel.start();
  t.after(() => kernel.close());
  const task = kernel.create(remoteInput, fixtures);
  kernel.command(task.id, 'approve', task.revision);
  const signal = await started.promise;
  kernel.command(task.id, 'pause');
  assert.equal(signal.aborted, true);
  assert.equal(kernel.command(task.id, 'resume').status, 'waiting_approval');
  gate.resolve({ rows, usage });
  await delay(10);
  assert.equal(calls, 1);
  const waiting = kernel.get(task.id);
  assert.equal(waiting.status, 'waiting_approval');
  assert.deepEqual(waiting.draft, []);
  assert.throws(() => kernel.command(task.id, 'approve', task.revision), { code: 'conflict' });
  assert.equal(kernel.command(task.id, 'cancel').status, 'cancelled');
});

test('a saved verified response can resume review without sending a second remote request', async t => {
  let calls = 0;
  const kernel = new TaskKernel({ path: ':memory:', stepDelay: 48, remote: {
    model: 'fixture-default', destination: 'https://api.openai.com/v1/responses',
    async compare() { calls += 1; return { rows, usage }; },
  } });
  kernel.start();
  t.after(() => kernel.close());
  const task = kernel.create(remoteInput, fixtures);
  kernel.command(task.id, 'approve', task.revision);
  await until(kernel, task.id, item => item.status === 'running' && item.checkpoint.step === 'verify');
  kernel.command(task.id, 'pause');
  assert.equal(kernel.command(task.id, 'resume').status, 'queued');
  const result = await until(kernel, task.id, item => item.status === 'review');
  assert.equal(calls, 1);
  assert.deepEqual(result.runs[0].usage, usage);
  assert.equal(result.runs[1].usage, undefined);
});

test('a value, source, or line outside the saved excerpts is rejected', () => {
  const sources = prepareSources(fixtures);
  assert.throws(() => verifyRows([{ label: 'Count', cells: [{ sourceId: 'S1', line: 2, value: '16' }] }], sources), { code: 'invalid' });
  assert.throws(() => verifyRows([{ label: 'Count', cells: [{ sourceId: 'S1', line: 6, value: '12' }] }], sources), { code: 'invalid' });
  assert.throws(() => verifyRows([{ label: 'Count', cells: [{ sourceId: 'S9', line: 2, value: '12' }] }], sources), { code: 'invalid' });
  assert.throws(() => verifyRows([rows[0], rows[0]], sources), { code: 'invalid' });
});

test('a citation must quote a complete number at the cited occurrence', () => {
  const sources = prepareSources([{ title: 'Synthetic values', text: 'Count: 120 (previously 12)\nScore: 0.81\nChange: −12%' }]);
  const cited = (line: number, value: string) => verifyRows([{ label: 'Measurement', cells: [{ sourceId: 'S1', line, value }] }], sources);
  assert.throws(() => cited(1, 'Count: 12'), { code: 'invalid' });
  assert.throws(() => cited(2, '0.8'), { code: 'invalid' });
  assert.throws(() => cited(3, '−12'), { code: 'invalid' });
  assert.equal(cited(1, '12')[0].cells[0].value, '12');
  assert.equal(cited(2, '0.81')[0].cells[0].value, '0.81');
  assert.equal(cited(3, '−12%')[0].cells[0].value, '−12%');
});
