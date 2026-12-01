import type { FastifyInstance, FastifyReply } from 'fastify';
import type { GraphStore } from '@knit-os/graph-vfs';
import { TaskError, type TaskKernel } from '@knit-os/kernel';
import { classifications, providers, taskLimits } from '@knit-os/kernel/types';
import { z } from 'zod';

const params = z.strictObject({ id: z.uuid() });
const revision = z.number().int().positive();
const taskInput = z.strictObject({
  goal: z.string().trim().min(1).max(taskLimits.goal),
  provider: z.enum(providers),
  model: z.string().trim().max(100).optional(),
  outputTokenLimit: z.number().int().min(taskLimits.minOutputTokens).max(taskLimits.maxOutputTokens).default(taskLimits.defaultOutputTokens),
});
const create = taskInput.extend({ sourceIds: z.array(z.uuid()).min(1).max(taskLimits.sources) });
const command = z.strictObject({
  action: z.enum(['approve', 'pause', 'resume', 'cancel', 'accept']), revision: revision.optional(),
});
const review = z.strictObject({
  revision,
  rowId: z.string().regex(/^[0-9a-f]{24}$/u),
  classification: z.enum(classifications),
  note: z.string().trim().max(taskLimits.correction),
});
const followUp = z.strictObject({ revision, note: z.string().trim().max(taskLimits.followUp) });
const remove = z.strictObject({ revision });

function taskEvents(reply: FastifyReply, kernel: TaskKernel, streams: Set<() => void>) {
  if (streams.size >= 24) return reply.code(503).send({ message: 'Close another workspace tab and reconnect.' });
  const response = reply.raw;
  reply.hijack();
  for (const [name, value] of Object.entries(reply.getHeaders())) {
    if (value !== undefined) response.setHeader(name, value);
  }
  response.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  response.write('retry: 1500\n\n');
  const unsubscribe = kernel.subscribe(id => {
    if (response.destroyed || response.writableEnded) return;
    if (response.writableLength > 64 * 1024) { response.destroy(); return; }
    response.write(`event: change\ndata: ${JSON.stringify({ id })}\n\n`);
  });
  const heartbeat = setInterval(() => {
    if (!response.destroyed && !response.writableEnded) response.write(': heartbeat\n\n');
  }, 15_000);
  heartbeat.unref();
  const close = () => {
    streams.delete(close);
    clearInterval(heartbeat);
    unsubscribe();
    if (!response.destroyed && !response.writableEnded) response.end();
  };
  streams.add(close);
  response.once('close', close);
}

export function registerTasks(app: FastifyInstance, graph: GraphStore, kernel: TaskKernel) {
  const streams = new Set<() => void>();
  app.addHook('onListen', async () => kernel.start());
  app.addHook('preClose', async () => { for (const close of streams) close(); });
  app.addHook('onClose', async () => kernel.close());

  app.get('/api/tasks/events', { exposeHeadRoute: false }, (_request, reply) => taskEvents(reply, kernel, streams));
  app.get('/api/tasks/config', () => kernel.config());
  app.get('/api/tasks', () => kernel.list());
  app.get('/api/tasks/:id', request => kernel.get(params.parse(request.params).id));
  app.get('/api/tasks/:id/approval', request => kernel.approval(params.parse(request.params).id));
  app.post('/api/tasks/sample', (_request, reply) => reply.code(201).send(kernel.sample()));

  app.post('/api/tasks', (request, reply) => {
    const { sourceIds, ...input } = create.parse(request.body);
    if (new Set(sourceIds).size !== sourceIds.length) throw new TaskError('invalid', 'Select each source once.');
    const sources = sourceIds.map(nodeId => {
      const node = graph.getNode(nodeId);
      const preview = graph.previewText(nodeId);
      if (!preview.text || (node.kind !== 'file' && node.kind !== 'note')) {
        throw new TaskError('invalid', 'Choose imported UTF-8 documents with readable text.');
      }
      return { nodeId, title: node.title, text: preview.text, truncated: preview.truncated };
    });
    return reply.code(201).send(kernel.create(input, sources));
  });

  app.post('/api/tasks/:id/command', request => {
    const action = command.parse(request.body);
    return kernel.command(params.parse(request.params).id, action.action, action.revision);
  });
  app.post('/api/tasks/:id/fork', (request, reply) => reply.code(201).send(kernel.fork(params.parse(request.params).id, taskInput.parse(request.body))));
  app.patch('/api/tasks/:id/review', request => {
    const { revision, rowId, ...edit } = review.parse(request.body);
    return kernel.review(params.parse(request.params).id, revision, rowId, edit);
  });
  app.post('/api/tasks/:id/continue', request => {
    const { revision, note } = followUp.parse(request.body);
    return kernel.continue(params.parse(request.params).id, revision, note);
  });
  app.delete('/api/tasks/:id', (request, reply) => {
    kernel.remove(params.parse(request.params).id, remove.parse(request.body).revision);
    return reply.code(204).send();
  });
}
