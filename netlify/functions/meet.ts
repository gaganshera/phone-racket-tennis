import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import { meet } from '../../shared/meet.ts';

export default (request: Request): Promise<Response> => {
  // Strong, or an answer could take a minute to show up.
  const store = getStore({ name: 'meet', consistency: 'strong' });
  return meet(request, { get: (key) => store.get(key), set: async (key, value) => { await store.set(key, value); }, delete: (key) => store.delete(key) });
};

export const config: Config = {
  path: ['/api/meet/:room', '/api/meet/:room/:player/:kind'],
  rateLimit: { windowLimit: 240, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
