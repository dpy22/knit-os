import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { GraphStore } from '@knit-os/graph-vfs';
import { importLimits } from '@knit-os/graph-vfs/types';
import type { GraphNode, GraphSnapshot, Hyperedge, ImportResult } from '@knit-os/graph-vfs/types';
import { createServer } from '../src/server.ts';

const loopback = '127.0.0.1:4317';
const local = { host: loopback };
const write = { ...local, 'x-knitos-client': 'workspace' };

async function multipart(form: FormData) {
  const request = new Request('http://127.0.0.1', { method: 'POST', body: form });
  return { payload: Buffer.from(await request.arrayBuffer()), type: request.headers.get('content-type')! };
}

test('local data requests enforce the loopback host, origin, and workspace write header', async t => {
  const app = createServer(new GraphStore(':memory:'), { development: true });
  t.after(() => app.close());
  const request = { method: 'POST' as const, url: '/api/nodes', payload: { kind: 'note', title: 'Synthetic note' } };
  for (const headers of [
    { ...write, host: 'untrusted.invalid:4317' },
    { ...write, origin: 'https://untrusted.invalid' },
    { ...write, 'sec-fetch-site': 'cross-site' },
    { ...local },
  ]) {
    const reply = await app.inject({ ...request, headers });
    assert.equal(reply.statusCode, 403);
    assert.equal(reply.headers['access-control-allow-origin'], undefined);
  }
  assert.equal((await app.inject({ url: '/api/graph', headers: { ...local, 'sec-fetch-site': 'cross-site' } })).statusCode, 403);
  const proxyHost = '127.0.0.1:5173';
  const accepted = await app.inject({ ...request, headers: { ...write, host: proxyHost, origin: `http://${proxyHost}` } });
  assert.equal(accepted.statusCode, 201);
  assert.equal(accepted.headers['cache-control'], 'no-store');
  assert.equal(accepted.headers['cross-origin-resource-policy'], 'same-origin');
  assert.equal(accepted.json<GraphNode>().title, 'Synthetic note');
  assert.equal((await app.inject({ ...request, headers: write, payload: { ...request.payload, title: ' ' } })).statusCode, 400);
});

test('multipart import, preview, file retrieval, search and group updates use the same graph', async t => {
  const app = createServer(new GraphStore(':memory:'));
  t.after(() => app.close());
  const form = new FormData();
  const title = '实验 Markdown.md';
  const text = '# Title\nSynthetic 计划 + <b>plain text</b>.';
  form.append('position', JSON.stringify({ x: 20, y: -7 }));
  form.append('files', new Blob([text], { type: 'text/markdown' }), title);
  form.append('files', new Blob([new Uint8Array([32, 0, 253])], { type: 'application/octet-stream' }), 'synthetic.bin');
  const upload = await multipart(form);
  const response = await app.inject({ method: 'POST', url: '/api/import', headers: { ...write, 'content-type': upload.type }, payload: upload.payload });
  assert.equal(response.statusCode, 201, response.body);
  const { nodeIds: [noteId, fileId], hyperedgeId } = response.json<ImportResult>();
  const graph = (await app.inject({ url: '/api/graph', headers: local })).json<GraphSnapshot>();
  assert.deepEqual(graph.hyperedges[0].nodeIds, [noteId, fileId]);
  assert.deepEqual(graph.nodes[0].position, { x: 20, y: -7 });
  assert.equal(graph.nodes[0].title, title);

  const preview = await app.inject({ url: `/api/nodes/${noteId}/preview`, headers: local });
  assert.equal(preview.statusCode, 200);
  assert.deepEqual(preview.json(), { text, truncated: false });
  const search = await app.inject({ url: `/api/search?q=${encodeURIComponent('计划 +')}`, headers: local });
  assert.deepEqual(search.json<GraphNode[]>().map(node => node.id), [noteId]);
  const sample = await app.inject({ url: `/api/nodes/${fileId}/download`, headers: local });
  assert.equal(sample.headers['content-type'], 'application/octet-stream');
  assert.match(String(sample.headers['content-disposition']), /^attachment;/);
  assert.deepEqual(sample.rawPayload, Buffer.from([32, 0, 253]));

  const renamed = await app.inject({ method: 'PATCH', url: `/api/hyperedges/${hyperedgeId}`, headers: write, payload: { label: 'Research' } });
  assert.equal(renamed.json<Hyperedge>().label, 'Research');
  const invalid = await app.inject({ method: 'PATCH', url: '/api/positions', headers: write, payload: {
    positions: [{ id: noteId, position: { x: 1, y: 2 } }, { id: randomUUID(), position: { x: 1, y: 2 } }],
  } });
  assert.equal(invalid.statusCode, 404);
  const unchanged = await app.inject({ url: `/api/nodes/${noteId}`, headers: local });
  assert.deepEqual(unchanged.json<GraphNode>().position, { x: 20, y: -7 });
});

test('oversized and incomplete uploads leave the graph empty', async t => {
  const app = createServer(new GraphStore(':memory:'));
  t.after(() => app.close());
  const oversized = new FormData();
  oversized.append('files', new Blob(['before']), 'before.txt');
  oversized.append('files', new Blob([new Uint8Array(importLimits.fileBytes + 1)]), 'oversized.bin');
  const upload = await multipart(oversized);
  const response = await app.inject({ method: 'POST', url: '/api/import', headers: { ...write, 'content-type': upload.type }, payload: upload.payload });
  assert.equal(response.statusCode, 413);
  const malformed = await app.inject({ method: 'POST', url: '/api/import', headers: { ...write, 'content-type': 'multipart/form-data; boundary=unfinished' }, payload: '--unfinished\r\n' });
  assert.equal(malformed.statusCode, 400);
  assert.deepEqual((await app.inject({ url: '/api/graph', headers: local })).json(), { nodes: [], edges: [], hyperedges: [] });
});
