import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GraphError, GraphStore } from '../src/store.ts';
import { importLimits } from '../src/types.ts';

test('node CRUD and coordinates survive a database reopen', t => {
  const directory = mkdtempSync(join(tmpdir(), 'knitos-graph-vfs-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const path = join(directory, 'workspace.sqlite');
  const first = new GraphStore(path);
  let id: string;
  try {
    const created = first.createNode({
      kind: 'note', title: '  First hypothesis  ', summary: 'Synthetic text',
      contentRef: 'fixture:example', metadata: { source: 'fixture' }, position: { x: 21, y: -5 },
    });
    id = created.id;
    assert.equal(created.title, 'First hypothesis');
    const changed = first.updateNode(id, { title: 'Second hypothesis', summary: null, metadata: { reviewed: true } });
    assert.equal(changed.createdAt, created.createdAt);
    assert.equal(changed.summary, undefined);
    assert.equal(changed.contentRef, 'fixture:example');
    first.moveNodes([{ id, position: { x: -12.5, y: 100.25 } }]);
  } finally {
    first.close();
  }

  const reopened = new GraphStore(path);
  try {
    const node = reopened.getNode(id);
    assert.equal(node.title, 'Second hypothesis');
    assert.deepEqual(node.metadata, { reviewed: true });
    assert.deepEqual(node.position, { x: -12.5, y: 100.25 });
    assert.throws(() => reopened.moveNodes([
      { id, position: { x: 10, y: 10 } }, { id: randomUUID(), position: { x: 2, y: 3 } },
    ]), (err: unknown) => err instanceof GraphError && err.code === 'not_found');
    assert.deepEqual(reopened.getNode(id).position, { x: -12.5, y: 100.25 });
    reopened.updateNode(id, { position: null });
    assert.equal(reopened.getNode(id).position, undefined);
    reopened.deleteNode(id);
    assert.throws(() => reopened.getNode(id), { code: 'not_found' });
    assert.deepEqual(reopened.graph(), { nodes: [], edges: [], hyperedges: [] });
  } finally {
    reopened.close();
  }
});

test('edges and overlapping hyperedges retain integrity through updates and deletes', t => {
  const store = new GraphStore(':memory:');
  t.after(() => store.close());
  const [first, second, third] = ['First', 'Second', 'Third'].map(title => store.createNode({ kind: 'note', title }).id);
  const edge = store.createEdge({ sourceId: first, targetId: second, relation: 'references', weight: 0.5 });
  assert.deepEqual(store.getEdge(edge.id), edge);
  assert.throws(() => store.createEdge(edge), { code: 'conflict' });
  assert.throws(() => store.updateEdge(edge.id, { sourceId: second }), { code: 'invalid' });
  assert.equal(store.updateEdge(edge.id, { relation: 'depends_on', weight: null }).weight, undefined);
  const removable = store.createEdge({ sourceId: second, targetId: third, relation: 'references' });
  store.deleteEdge(removable.id);
  assert.throws(() => store.getEdge(removable.id), { code: 'not_found' });

  const pair = store.createHyperedge({ label: 'Pair', nodeIds: [first, second] });
  const collection = store.createHyperedge({ label: 'Collection', nodeIds: [third, first, second] });
  assert.deepEqual(store.getHyperedge(collection.id).nodeIds, [third, first, second]);
  assert.throws(() => store.createHyperedge({ label: 'Duplicate', nodeIds: [first, first] }), { code: 'invalid' });
  assert.throws(() => store.updateHyperedge(collection.id, { label: 'Invalid', nodeIds: [second, randomUUID()] }), { code: 'not_found' });
  assert.deepEqual(store.getHyperedge(collection.id), collection);
  const updated = store.updateHyperedge(collection.id, { label: 'Reordered', nodeIds: [second, first, third], color: '#ab3210' });
  assert.deepEqual(updated.nodeIds, [second, first, third]);
  assert.equal(updated.color, '#ab3210');

  store.deleteNode(first);
  assert.throws(() => store.getEdge(edge.id), { code: 'not_found' });
  assert.throws(() => store.getHyperedge(pair.id), { code: 'not_found' });
  assert.deepEqual(store.getHyperedge(collection.id).nodeIds, [second, third]);
  store.deleteHyperedge(collection.id);
  assert.deepEqual(store.graph().hyperedges, []);
});

test('file import preserves bytes, creates one group, and supports literal text search', t => {
  const store = new GraphStore(':memory:');
  t.after(() => store.close());
  const markdown = '# Fixture\n50%_Plan 与验收计划\n<b>literal text</b>';
  const bytes = new TextEncoder().encode(markdown);
  const binary = new Uint8Array([0, 15, 255, 7]);
  const result = store.importFiles([
    { name: 'fixture/Example.md', mediaType: 'application/octet-stream', bytes },
    { name: 'Sample.bin', mediaType: 'application/octet-stream', bytes: binary },
  ], { x: 100, y: 70 });
  const [noteId, fileId] = result.nodeIds;
  assert.ok(result.hyperedgeId);
  assert.deepEqual(store.getHyperedge(result.hyperedgeId).nodeIds, [noteId, fileId]);
  const note = store.getNode(noteId);
  assert.equal(note.title, 'Example.md');
  assert.equal(note.kind, 'note');
  assert.equal(note.contentRef, `knit:local/${noteId}`);
  assert.deepEqual(note.position, { x: 100, y: 70 });
  assert.deepEqual(store.getNode(fileId).position, { x: 360, y: 70 });
  assert.deepEqual(store.readBytes(fileId), binary);
  assert.deepEqual(store.previewText(noteId), { text: markdown, truncated: false });
  assert.deepEqual(store.previewText(fileId), { text: null, truncated: false });
  assert.deepEqual(store.search('50%_plAN').map(node => node.id), [noteId]);
  assert.deepEqual(store.search('验收').map(node => node.id), [noteId]);
  assert.deepEqual(store.search('Sample').map(node => node.id), [fileId]);

  const single = store.importFiles([{ name: 'Long.txt', mediaType: 'text/plain', bytes: new Uint8Array(16_005).fill(65) }], { x: 0, y: 0 });
  assert.equal(single.hyperedgeId, undefined);
  assert.equal(store.previewText(single.nodeIds[0]).text?.length, 16_000);
  assert.equal(store.previewText(single.nodeIds[0]).truncated, true);
  const previous = store.graph();
  const excess = Array.from({ length: importLimits.files + 1 }, () => ({ name: 'Extra.md', mediaType: 'text/markdown', bytes }));
  assert.throws(() => store.importFiles(excess, { x: 0, y: 0 }), { code: 'too_large' });
  assert.deepEqual(store.graph(), previous);
});
