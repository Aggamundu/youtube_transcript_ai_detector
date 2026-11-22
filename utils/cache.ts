import { browser } from 'wxt/browser';
import type { Verdict } from './types';

export const VERDICT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const INSUFFICIENT_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ENTRIES = 500;
// Bump when the backend's scoring changes (model, threshold or how sections are combined), so verdicts saved
// under the old rule are not shown again. 2: the headline became the mean of all sections (was 3 of them).
// 3: the "unclear" band was removed. 4: round-4 model, and one-section videos above 0.5 became "Possibly AI".
export const CACHE_VERSION = 4;

const INDEX_KEY = `cacheIndex:v${CACHE_VERSION}`;

interface Entry {
  verdict: Verdict;
  expiresAt: number;
}

/** Builds the storage key for one video's cached verdict. */
function keyFor(videoId: string): string {
  return `verdict:v${CACHE_VERSION}:${videoId}`;
}

/** Returns the cached verdict for a video, or null when missing or expired. */
export async function getCachedVerdict(videoId: string, now = Date.now()): Promise<Verdict | null> {
  const key = keyFor(videoId);
  const entry = (await browser.storage.local.get(key))[key] as Entry | undefined;
  if (!entry || entry.expiresAt <= now) return null;
  return entry.verdict;
}

/** Stores a verdict and evicts the oldest entries beyond the cap. */
export async function setCachedVerdict(videoId: string, verdict: Verdict, now = Date.now()): Promise<void> {
  const ttl = verdict.band === 'insufficient' ? INSUFFICIENT_TTL_MS : VERDICT_TTL_MS;
  const stored = (await browser.storage.local.get(INDEX_KEY))[INDEX_KEY] as string[] | undefined;
  const index = (stored ?? []).filter((id) => id !== videoId);
  index.push(videoId);
  const evicted = index.splice(0, Math.max(0, index.length - MAX_ENTRIES));
  if (evicted.length > 0) await browser.storage.local.remove(evicted.map(keyFor));
  await browser.storage.local.set({
    [keyFor(videoId)]: { verdict, expiresAt: now + ttl } satisfies Entry,
    [INDEX_KEY]: index,
  });
}
