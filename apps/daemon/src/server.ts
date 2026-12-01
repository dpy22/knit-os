import Fastify from 'fastify';
import type { FastifyReply, FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import staticFiles from '@fastify/static';
import { GraphError, GraphStore } from '@knit-os/graph-vfs';
import { importLimits } from '@knit-os/graph-vfs/types';
import type { ImportFile, Point } from '@knit-os/graph-vfs/types';
import { TaskError, type TaskKernel } from '@knit-os/kernel';
import { ZodError } from 'zod';
import * as input from './inputs.ts';
import { registerTasks } from './tasks.ts';

export const host = '127.0.0.1';
export const port = 4317;
const maxUploadRequest = importLimits.batchBytes + 256 * 1024;
const statusByCode = { invalid: 400, not_found: 404, conflict: 409, too_large: 413, unavailable: 503 } as const;

interface ServerOptions {
  development?: boolean;
  staticRoot?: string;
  kernel?: TaskKernel;
}

function fail(reply: FastifyReply, status: number, message: string) {
  return reply.code(status).send({ message });
}

async function readUpload(request: FastifyRequest): Promise<{ files: ImportFile[]; origin: Point }> {
  const files: ImportFile[] = [];
  let origin: Point | undefined;
  let totalBytes = 0;
  if (Number(request.headers['content-length']) > maxUploadRequest) {
    throw new GraphError('too_large', 'This import exceeds the batch limit.');
  }
  try {
    for await (const part of request.parts()) {
      if (part.type === 'field') {
        if (part.fieldname !== 'position' || typeof part.value !== 'string' || part.valueTruncated || origin) {
          throw new GraphError('invalid', 'Invalid import position.');
        }
        origin = input.position.parse(JSON.parse(part.value));
        continue;
      }
      if (part.fieldname !== 'files' || !part.filename) throw new GraphError('invalid', 'Choose named files for the import.');
      const bytes = await part.toBuffer();
      totalBytes += bytes.byteLength;
      if (bytes.byteLength > importLimits.fileBytes || totalBytes > importLimits.batchBytes) {
        throw new GraphError('too_large', 'This import exceeds the file or batch limit.');
      }
      files.push({ name: part.filename, mediaType: part.mimetype, bytes });
    }
  } catch (error) {
    if (error instanceof GraphError) throw error;
    if ((error as { statusCode?: number }).statusCode === 413) {
      throw new GraphError('too_large', 'This import exceeds the file or batch limit.');
    }
    throw new GraphError('invalid', 'The upload could not be read. Choose the files again.');
  }
  return { files, origin: origin ?? { x: 48, y: 80 } };
}

export function createServer(store: GraphStore, options: ServerOptions = {}) {
  const app = Fastify({ bodyLimit: 64 * 1024, requestTimeout: 60_000 });
  const allowedHosts = new Set([`${host}:${port}`, `localhost:${port}`]);
  if (options.development) {
    allowedHosts.add(`${host}:5173`);
    allowedHosts.add('localhost:5173');
  }

  app.addHook('onRequest', async (request, reply) => {
    const requestHost = request.headers.host;
    if (!requestHost || !allowedHosts.has(requestHost)) return fail(reply, 403, 'Use the KnitOS loopback address.');
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy', 'no-referrer');
    if (options.staticRoot) {
      reply.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    }
    if (!request.routeOptions.url?.startsWith('/api/')) return;

    reply.header('Cache-Control', 'no-store').header('Cross-Origin-Resource-Policy', 'same-origin');
    const origin = request.headers.origin;
    if ((origin && origin !== `http://${requestHost}`) || request.headers['sec-fetch-site'] === 'cross-site') {
      return fail(reply, 403, 'Requests must come from the local workspace.');
    }
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.headers['x-knitos-client'] !== 'workspace') {
      return fail(reply, 403, 'A workspace request header is required.');
    }
  });

  app.addHook('onClose', async () => store.close());
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof GraphError || error instanceof TaskError) return fail(reply, statusByCode[error.code], error.message);
    if (error instanceof ZodError) return fail(reply, 400, 'One or more workspace fields are invalid.');
    const status = (error as { statusCode?: number }).statusCode ?? 500;
    if (status === 413) return fail(reply, 413, 'The request exceeds the upload or data limit.');
    if (status >= 400 && status < 500) return fail(reply, status, 'The workspace request is invalid.');
    console.error('KnitOS could not process a workspace request.');
    return fail(reply, 500, 'The local workspace could not save or load this change.');
  });

  app.register(multipart, {
    limits: { files: importLimits.files, fields: 1, fieldSize: 512, fileSize: importLimits.fileBytes + 1 },
  });

  app.get('/api/health', () => ({ ok: true }));
  app.get('/api/graph', () => store.graph());
  app.get('/api/search', request => store.search(input.search.parse(request.query).q));
  app.post('/api/import', async (request, reply) => {
    const { files, origin } = await readUpload(request);
    return reply.code(201).send(store.importFiles(files, origin));
  });

  app.get('/api/nodes/:id', request => store.getNode(input.byId.parse(request.params).id));
  app.post('/api/nodes', (request, reply) => reply.code(201).send(store.createNode(input.newNode.parse(request.body))));
  app.patch('/api/nodes/:id', request => store.updateNode(input.byId.parse(request.params).id, input.nodePatch.parse(request.body)));
  app.delete('/api/nodes/:id', (request, reply) => {
    store.deleteNode(input.byId.parse(request.params).id);
    return reply.code(204).send();
  });
  app.patch('/api/positions', (request, reply) => {
    store.moveNodes(input.positionChanges.parse(request.body).positions);
    return reply.code(204).send();
  });
  app.get('/api/nodes/:id/preview', request => store.previewText(input.byId.parse(request.params).id));
  app.get('/api/nodes/:id/download', (request, reply) => {
    const { id } = input.byId.parse(request.params);
    const node = store.getNode(id);
    const bytes = store.readBytes(id);
    if (!bytes) throw new GraphError('not_found', 'This node has no local file.');
    const name = typeof node.metadata.name === 'string' ? node.metadata.name : 'download';
    const filename = encodeURIComponent(name.slice(0, 200).toWellFormed()).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
    return reply.type('application/octet-stream').header('Content-Disposition', `attachment; filename*=UTF-8''${filename}`).send(Buffer.from(bytes));
  });

  app.get('/api/edges/:id', request => store.getEdge(input.byId.parse(request.params).id));
  app.post('/api/edges', (request, reply) => reply.code(201).send(store.createEdge(input.newEdge.parse(request.body))));
  app.patch('/api/edges/:id', request => store.updateEdge(input.byId.parse(request.params).id, input.edgePatch.parse(request.body)));
  app.delete('/api/edges/:id', (request, reply) => {
    store.deleteEdge(input.byId.parse(request.params).id);
    return reply.code(204).send();
  });

  app.get('/api/hyperedges/:id', request => store.getHyperedge(input.byId.parse(request.params).id));
  app.post('/api/hyperedges', (request, reply) => reply.code(201).send(store.createHyperedge(input.newHyperedge.parse(request.body))));
  app.patch('/api/hyperedges/:id', request => store.updateHyperedge(input.byId.parse(request.params).id, input.hyperedgePatch.parse(request.body)));
  app.delete('/api/hyperedges/:id', (request, reply) => {
    store.deleteHyperedge(input.byId.parse(request.params).id);
    return reply.code(204).send();
  });

  if (options.kernel) registerTasks(app, store, options.kernel);
  if (options.staticRoot) app.register(staticFiles, { root: options.staticRoot, dotfiles: 'deny' });
  return app;
}
