import { browser } from 'wxt/browser';

// Anonymous usage counts sent to Google Analytics 4 through its Measurement Protocol, from the background worker only.
// Nothing is sent unless both values are set at build time (in .env.production.local), so dev builds never report.
// No video IDs, transcripts, URLs or install IDs are sent: only the event name, the parameters below and a random
// analytics client ID that is separate from the install ID used for the daily check limit.

const ENDPOINT = 'https://www.google-analytics.com/mp/collect';
const CLIENT_KEY = 'gaClientId';
const DAY_KEY = 'gaLastActiveDay';
const SESSION_KEY = 'gaSession';
// GA4 starts a new session after 30 minutes without events.
export const SESSION_TIMEOUT_MS = 30 * 60_000;

export type AnalyticsEventName = 'script_scanned' | 'ai_flagged' | 'popup_opened' | 'daily_active';
export type AnalyticsParams = Record<string, string | number>;

export interface AnalyticsConfig {
  measurementId?: string;
  apiSecret?: string;
}

export interface TrackOptions {
  config?: AnalyticsConfig;
  fetchFn?: typeof fetch;
  now?: number;
}

const BUILD_CONFIG: AnalyticsConfig = {
  measurementId: import.meta.env.WXT_GA_MEASUREMENT_ID,
  apiSecret: import.meta.env.WXT_GA_API_SECRET,
};

/** Returns true when both the measurement ID and the API secret are set. */
export function analyticsConfigured(config: AnalyticsConfig = BUILD_CONFIG): boolean {
  return Boolean(config.measurementId && config.apiSecret);
}

/** Returns the analytics client ID, creating and saving it the first time. */
async function getClientId(): Promise<string> {
  const stored = (await browser.storage.local.get(CLIENT_KEY))[CLIENT_KEY] as string | undefined;
  if (stored) return stored;
  const created = crypto.randomUUID();
  await browser.storage.local.set({ [CLIENT_KEY]: created });
  return created;
}

/** Returns the current session ID, starting a new one after 30 minutes without events. */
async function getSessionId(now: number): Promise<string> {
  const stored = (await browser.storage.session.get(SESSION_KEY))[SESSION_KEY] as
    | { id: string; lastAt: number }
    | undefined;
  const id = stored && now - stored.lastAt < SESSION_TIMEOUT_MS ? stored.id : String(now);
  await browser.storage.session.set({ [SESSION_KEY]: { id, lastAt: now } });
  return id;
}

/** Returns true (and records today) the first time it is called on a given UTC day. */
async function isFirstEventToday(now: number): Promise<boolean> {
  const today = new Date(now).toISOString().slice(0, 10);
  const last = (await browser.storage.local.get(DAY_KEY))[DAY_KEY] as string | undefined;
  if (last === today) return false;
  await browser.storage.local.set({ [DAY_KEY]: today });
  return true;
}

/** Builds the Measurement Protocol body for a batch of events. */
export function buildPayload(clientId: string, sessionId: string, events: AnalyticsEvent[]): string {
  return JSON.stringify({
    client_id: clientId,
    // Without a session ID and engagement time, GA4 does not count the events as active users.
    events: events.map(({ name, params }) => ({
      name,
      params: { session_id: sessionId, engagement_time_msec: 100, ...params },
    })),
  });
}

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  params?: AnalyticsParams;
}

/** Sends one event (plus the daily heartbeat if it is the first today); never throws. */
export function track(name: AnalyticsEventName, params: AnalyticsParams = {}, options: TrackOptions = {}) {
  return trackMany([{ name, params }], options);
}

/** Sends several events in one request, adding the daily heartbeat if none has gone today; never throws. */
export async function trackMany(
  batch: AnalyticsEvent[],
  { config = BUILD_CONFIG, fetchFn = fetch, now = Date.now() }: TrackOptions = {},
): Promise<void> {
  if (!analyticsConfigured(config)) return;
  try {
    const firstToday = await isFirstEventToday(now);
    // The heartbeat goes at most once a day, whether asked for directly or added to another event.
    const events = batch.filter((event) => event.name !== 'daily_active');
    if (firstToday) events.unshift({ name: 'daily_active' });
    if (events.length === 0) return;
    const url = `${ENDPOINT}?measurement_id=${encodeURIComponent(config.measurementId!)}&api_secret=${encodeURIComponent(config.apiSecret!)}`;
    // no-cors: the extension has no host permission for Google, and the response is not needed.
    await fetchFn(url, {
      method: 'POST',
      mode: 'no-cors',
      body: buildPayload(await getClientId(), await getSessionId(now), events),
    });
  } catch {
    // Analytics must never affect checking videos.
  }
}
