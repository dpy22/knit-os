import { importLimits } from '@knit-os/graph-vfs/types';
import type { GraphNode, GraphSnapshot, ImportResult, Point, TextPreview } from '@knit-os/graph-vfs/types';

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.method && options.method !== 'GET') headers.set('X-KnitOS-Client', 'workspace');
  if (typeof options.body === 'string') headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`/api${path}`, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new Error('The local service is unavailable. Check that KnitOS is running and try again.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(body?.message ?? 'The local service could not complete this request.');
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function edit<T>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: object): Promise<T> {
  return request<T>(path, { method, body: body && JSON.stringify(body) });
}

export function loadGraph(signal?: AbortSignal) {
  return request<GraphSnapshot>('/graph', { signal });
}

export function searchGraph(term: string, signal: AbortSignal) {
  return request<GraphNode[]>(`/search?q=${encodeURIComponent(term)}`, { signal });
}

export function readPreview(id: string, signal: AbortSignal) {
  return request<TextPreview>(`/nodes/${id}/preview`, { signal });
}

export async function uploadFiles(files: File[], position: Point) {
  if (files.length > importLimits.files) throw new Error(`Choose up to ${importLimits.files} files per import.`);
  if (files.some(file => file.size > importLimits.fileBytes)) throw new Error('Each file must be 12 MiB or smaller.');
  if (files.reduce((total, file) => total + file.size, 0) > importLimits.batchBytes) {
    throw new Error('The files must total 24 MiB or less.');
  }
  const data = new FormData();
  data.set('position', JSON.stringify(position));
  for (const file of files) data.append('files', file, file.name);
  return request<ImportResult>('/import', { method: 'POST', body: data });
}
