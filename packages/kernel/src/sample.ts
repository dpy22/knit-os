import type { SourceInput } from './types.ts';

export const sampleGoal = 'Compare sample size, metric, reported score, and evaluation split across the trial records.';

export const sampleSources: SourceInput[] = [
  {
    title: 'Baseline.md',
    text: '# Baseline\nSample size: 120\nMetric: F1\nReported score: 0.81\nEvaluation split: held-out\n',
  },
  {
    title: 'Candidate.md',
    text: '# Candidate\nSample size: 120\nMetric: F1\nReported score: 0.86\nEvaluation split: held-out\n',
  },
  {
    title: 'Review notes.md',
    text: '# Review notes\nSample size: 120\nMetric: F1\nReported score: 0.84\nEvaluation split: validation\n',
  },
];
