import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';

/** Calls last a minute, so once a day anything left behind is thrown away. */
export default async (): Promise<void> => {
  const store = getStore('meet'), { blobs } = await store.list();
  for (const { key } of blobs) await store.delete(key);
};

export const config: Config = { schedule: '@daily' };
