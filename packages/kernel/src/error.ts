import type { ModelUsage } from './types.ts';

type Code = 'invalid' | 'not_found' | 'conflict' | 'unavailable';

export class TaskError extends Error {
  readonly code: Code;
  readonly usage?: ModelUsage;

  constructor(code: Code, message: string, usage?: ModelUsage) {
    super(message);
    this.name = 'TaskError';
    this.code = code;
    this.usage = usage;
  }
}
