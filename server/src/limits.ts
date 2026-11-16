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
 * KV is not atomic, so concurrent requests can slip past; the spend cap is the hard backstop.
 */
export async function bump(kv: KV, key: string, limit: number, by = 1): Promise<boolean> {
  const current = Number((await kv.get(key)) ?? 0);
  if (current + by > limit) return false;
  await kv.put(key, String(current + by), { expirationTtl: DAY_SECONDS * 2 });
  return true;
}

/** Returns true when the day's estimated spend has already reached the cap. */
export async function overSpendCap(kv: KV, capMicroUsd: number): Promise<boolean> {
  return Number((await kv.get(`spend:${today()}`)) ?? 0) >= capMicroUsd;
}

/** Adds an estimated cost in micro-dollars to the day's spend. */
export async function recordSpend(kv: KV, microUsd: number): Promise<void> {
  const key = `spend:${today()}`;
  const current = Number((await kv.get(key)) ?? 0);
  await kv.put(key, String(Math.round(current + microUsd)), { expirationTtl: DAY_SECONDS * 2 });
}
