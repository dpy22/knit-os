import { edgeRelations, nodeKinds } from '@knit-os/graph-vfs/types';
import { z } from 'zod';

const label = z.string().trim().min(1).max(200);
const summary = z.string().max(4000);
const contentRef = z.string().max(2000);
const id = z.uuid();
const color = z.string().regex(/^#[0-9a-f]{6}$/i);

export const position = z.strictObject({ x: z.number(), y: z.number() });
export const byId = z.strictObject({ id });
export const search = z.strictObject({ q: z.string().trim().min(1).max(200) });

export const newNode = z.strictObject({
  kind: z.enum(nodeKinds), title: label, summary: summary.optional(), contentRef: contentRef.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(), position: position.optional(),
});
export const nodePatch = newNode.partial().extend({
  summary: summary.nullish(), contentRef: contentRef.nullish(), position: position.nullish(),
});
export const positionChanges = z.strictObject({
  positions: z.array(z.strictObject({ id, position })).min(1).max(500),
});

export const newEdge = z.strictObject({
  sourceId: id, targetId: id, relation: z.enum(edgeRelations), weight: z.number().optional(),
});
export const edgePatch = newEdge.partial().extend({ weight: z.number().nullish() });

export const newHyperedge = z.strictObject({
  label, nodeIds: z.array(id).min(2).max(500), color: color.optional(),
});
export const hyperedgePatch = newHyperedge.partial().extend({ color: color.nullish() });
