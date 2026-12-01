import { createHash } from 'node:crypto';
import { z } from 'zod';
import { TaskError } from './error.ts';
import { taskLimits } from './types.ts';
import type { CandidateRow, ComparisonRow, SourceInput, Task, TaskSource } from './types.ts';

const answer = z.strictObject({
  rows: z.array(z.strictObject({
    label: z.string().trim().min(1).max(100),
    cells: z.array(z.strictObject({
      sourceId: z.string(), line: z.number().int().positive(), value: z.string().trim().min(1).max(500),
    })).min(1).max(taskLimits.sources),
  })).min(1).max(taskLimits.rows),
});

const numberInText = /[-+−]?\p{Nd}+(?:[.,，．٫٬]\p{Nd}+)*(?:[eE][-+−]?\p{Nd}+)?(?:[ \u00a0]?[%％‰])?/gu;

function normalize(value: string) { return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase(); }

function matchesCitation(line: string, value: string): boolean {
  let start = line.indexOf(value);
  if (start === -1) return false;
  const numbers = [...value.matchAll(numberInText)];
  if (!numbers.length) return true;
  const sourceNumbers = new Map([...line.matchAll(numberInText)].map(match => [match.index, match[0]]));
  while (start !== -1) {
    if (numbers.every(match => sourceNumbers.get(start + match.index) === match[0])) return true;
    start = line.indexOf(value, start + 1);
  }
  return false;
}

function excerptValue(text: string): string {
  const value = text.trim();
  if (value.length <= 500) return value;
  const crossing = [...value.matchAll(numberInText)].find(match => match.index < 500 && match.index + match[0].length > 500);
  return value.slice(0, crossing?.index ?? 500).trimEnd().toWellFormed();
}

export function prepareSources(inputs: SourceInput[]): TaskSource[] {
  if (!inputs.length || inputs.length > taskLimits.sources) throw new TaskError('invalid', 'Choose one to six text sources.');
  return inputs.map((source, index) => {
    const normalized = source.text.replace(/\r\n?/gu, '\n');
    const excerpt = normalized.slice(0, taskLimits.sourceCharacters).toWellFormed();
    const allLines = excerpt.split('\n');
    const lines = allLines.slice(0, taskLimits.lines);
    if (!lines.some(line => line.trim())) throw new TaskError('invalid', 'Each source needs readable text in the selected excerpt.');
    return {
      id: `S${index + 1}`, title: source.title, nodeId: source.nodeId, lines,
      truncated: Boolean(source.truncated) || excerpt.length < normalized.length || allLines.length > lines.length,
    };
  });
}

export function verifyRows(rows: unknown, sources: TaskSource[]): ComparisonRow[] {
  const parsed = answer.safeParse({ rows });
  if (!parsed.success) throw new TaskError('invalid', 'The comparison was incomplete. Try a narrower goal.');
  const byId = new Map(sources.map(source => [source.id, source]));
  const labels = new Set<string>();
  return parsed.data.rows.map(row => {
    const label = normalize(row.label);
    const seen = new Set<string>();
    if (labels.has(label)) throw new TaskError('invalid', 'The comparison returned duplicate topics. Try again.');
    labels.add(label);
    for (const cell of row.cells) {
      const line = byId.get(cell.sourceId)?.lines[cell.line - 1];
      if (seen.has(cell.sourceId) || line === undefined || !matchesCitation(line, cell.value)) {
        throw new TaskError('invalid', 'A proposed value did not match its cited source line. Try again with narrower excerpts.');
      }
      seen.add(cell.sourceId);
    }
    const values = new Set(row.cells.map(cell => normalize(cell.value)));
    return {
      ...row, id: createHash('sha256').update(label).digest('hex').slice(0, 24),
      classification: row.cells.length < sources.length ? 'incomplete' : values.size === 1 ? 'match' : 'different',
    };
  });
}

export function retainReviews(rows: ComparisonRow[], previous: ComparisonRow[]): ComparisonRow[] {
  const merged = new Map(rows.map(row => [row.id, row]));
  for (const row of previous) {
    if (!row.review) continue;
    const current = merged.get(row.id);
    merged.set(row.id, current ? { ...current, review: row.review } : row);
  }
  const draft = [...merged.values()];
  let available = taskLimits.rows - draft.filter(row => row.review).length;
  return draft.filter(row => row.review || available-- > 0);
}

export function compareLocally(task: Task): CandidateRow[] {
  const byLabel = new Map<string, CandidateRow>();
  for (const source of task.sources) {
    for (const [index, text] of source.lines.entries()) {
      const fields = /^\s*(?:[-*]\s+)?([^:：#][^:：]{0,79})[:：]\s*(.+)$/u.exec(text);
      if (!fields) continue;
      const label = fields[1].trim();
      const key = normalize(label);
      const value = excerptValue(fields[2]);
      if (!key || !value) continue;
      const row = byLabel.get(key) ?? { label, cells: [] };
      if (!row.cells.some(cell => cell.sourceId === source.id)) row.cells.push({ sourceId: source.id, line: index + 1, value });
      byLabel.set(key, row);
    }
  }
  if (!byLabel.size) {
    return [{ label: 'Opening excerpt', cells: task.sources.flatMap(source => {
      for (const [index, line] of source.lines.entries()) {
        const value = excerptValue(line);
        if (value) return [{ sourceId: source.id, line: index + 1, value }];
      }
      return [];
    }) }];
  }
  const goal = normalize(task.followUp || task.goal);
  const matching = [...byLabel].filter(([label]) => goal.includes(label)).map(([, row]) => row);
  return (matching.length ? matching : [...byLabel.values()]).slice(0, taskLimits.rows);
}
