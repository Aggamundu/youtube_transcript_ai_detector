export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const DAY_SECONDS = 86_400;

/** Returns today's UTC date as YYYY-MM-DD, used to scope daily counters. */
export function today(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Adds to a daily counter and reports whether it stayed within the limit.
 * KV is not atomic, so a burst of concurrent requests can slip slightly past the limit.
 */
export async function bump(kv: KV, key: string, limit: number, by = 1): Promise<boolean> {
  const current = Number((await kv.get(key)) ?? 0);
  if (current + by > limit) return false;
  await kv.put(key, String(current + by), { expirationTtl: DAY_SECONDS * 2 });
  return true;
}
