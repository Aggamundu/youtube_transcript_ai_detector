import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { SESSION_TIMEOUT_MS, track, trackMany } from '../utils/analytics';

const config = { measurementId: 'G-TEST', apiSecret: 'secret' };
const DAY = Date.UTC(2026, 10, 29, 12);

/** Returns a fake fetch and a helper that decodes the event names and bodies it was sent. */
function fakeFetch() {
  const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
  const bodies = () =>
    fetchFn.mock.calls.map((call) => JSON.parse((call as unknown as [string, RequestInit])[1].body as string));
  return { fetchFn: fetchFn as unknown as typeof fetch, calls: fetchFn.mock.calls, bodies };
}

describe('analytics', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('sends nothing when the measurement ID or API secret is missing', async () => {
    const { fetchFn, calls } = fakeFetch();
    await track('popup_opened', {}, { config: {}, fetchFn, now: DAY });
    await track('popup_opened', {}, { config: { measurementId: 'G-TEST' }, fetchFn, now: DAY });
    expect(calls).toHaveLength(0);
  });

  it('adds the daily heartbeat to the first event of each UTC day only', async () => {
    const { fetchFn, bodies } = fakeFetch();
    await track('popup_opened', {}, { config, fetchFn, now: DAY });
    await track('popup_opened', {}, { config, fetchFn, now: DAY + 60_000 });
    await track('daily_active', {}, { config, fetchFn, now: DAY + 120_000 });
    await track('popup_opened', {}, { config, fetchFn, now: DAY + 24 * 3600_000 });
    const names = bodies().map((b) => b.events.map((e: { name: string }) => e.name));
    expect(names).toEqual([['daily_active', 'popup_opened'], ['popup_opened'], ['daily_active', 'popup_opened']]);
  });

  it('keeps one client ID, reuses the session for 30 minutes, and sends no video ID', async () => {
    const { fetchFn, calls, bodies } = fakeFetch();
    const params = { band: 'many', source: 'server', sections: 3 };
    await trackMany([{ name: 'script_scanned', params }, { name: 'ai_flagged', params }], { config, fetchFn, now: DAY });
    await track('popup_opened', {}, { config, fetchFn, now: DAY + SESSION_TIMEOUT_MS - 1 });
    await track('popup_opened', {}, { config, fetchFn, now: DAY + 2 * SESSION_TIMEOUT_MS });
    const [a, b, c] = bodies();
    expect(a.client_id).toBe(b.client_id);
    expect(b.client_id).toBe(c.client_id);
    expect(a.events[1]).toEqual({
      name: 'script_scanned',
      params: { session_id: String(DAY), engagement_time_msec: 100, ...params },
    });
    expect(b.events[0].params.session_id).toBe(String(DAY));
    expect(c.events[0].params.session_id).toBe(String(DAY + 2 * SESSION_TIMEOUT_MS));
    expect(String((calls[0] as unknown as [string])[0])).toBe('https://www.google-analytics.com/mp/collect?measurement_id=G-TEST&api_secret=secret');
  });

  it('never throws when the request fails', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    await expect(track('popup_opened', {}, { config, fetchFn, now: DAY })).resolves.toBeUndefined();
  });
});
