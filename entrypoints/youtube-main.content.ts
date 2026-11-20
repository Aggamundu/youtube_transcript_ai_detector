import {
  type CaptionText,
  type CaptionTrack,
  EMPTY_CAPTIONS,
  fetchCaptionText,
  joinCues,
  parseCaptionRequest,
  parseTimestamp,
} from '@/utils/captions';
import {
  type TranscriptRequestMessage,
  type TranscriptResponseMessage,
  WINDOW_SOURCE,
} from '@/utils/messages';
import { getTranscript, type TranscriptEnv } from '@/utils/transcript-source';
import type { TranscriptResponse } from '@/utils/types';
import { isVideoId } from '@/utils/video-id';

// Runs in the page's own JavaScript world: it can read the player and see YouTube's signed caption requests.
// WXT's `browser` API is not available here, so this file only talks to the page and to window messages.
// The fallback order itself lives in utils/transcript-source.ts, where it is unit tested.

const PANEL_WAIT_MS = 3_000;
const POLL_MS = 250;

/** Caption request URLs the player made with a proof-of-origin token, keyed by video ID. */
const captured = new Map<string, string>();

/** Waits for a function to return a value, polling until the timeout. */
async function waitFor<T>(read: () => T | null | undefined, timeoutMs: number): Promise<T | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Records the URL when it is a signed caption request. */
function recordCaptionUrl(url: string) {
  const request = parseCaptionRequest(url, location.origin);
  if (request) captured.set(request.videoId, request.url);
}

/** Records caption requests the page already made, for when this script was injected after the player loaded. */
function scanResourceTiming() {
  for (const entry of performance.getEntriesByType('resource')) recordCaptionUrl(entry.name);
}

/** Logs a diagnostic line; filter the page console by "[ai-script-check]" to follow a check. */
function debug(...args: unknown[]) {
  console.debug('[ai-script-check]', ...args);
}

/** Wraps fetch and XMLHttpRequest so the player's own caption requests can be reused. */
function hookNetwork() {
  const originalFetch = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    recordCaptionUrl(input instanceof Request ? input.url : String(input));
    return originalFetch.call(this, input, init);
  };
  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: any[]) {
    recordCaptionUrl(String(url));
    return (originalOpen as any).call(this, method, url, ...rest);
  };
}

/** Returns the player element that exposes the player API, preferring the Shorts player on Shorts pages. */
function getPlayerElement(): any {
  const ids = location.pathname.startsWith('/shorts/')
    ? ['#shorts-player', '#movie_player']
    : ['#movie_player', '#shorts-player'];
  for (const selector of ids) {
    const el = document.querySelector(selector) as any;
    if (el?.getPlayerResponse) return el;
  }
  return null;
}

/** Reads the player response for the given video, or null while it is missing or belongs to another video. */
function readPlayerResponse(videoId: string): any {
  const candidates = [getPlayerElement()?.getPlayerResponse?.(), (window as any).ytInitialPlayerResponse];
  return candidates.find((response) => response?.videoDetails?.videoId === videoId) ?? null;
}

/** Asks the player to load a caption track so it makes its own signed caption request. */
function triggerCaptionLoad(track: CaptionTrack) {
  const player = getPlayerElement();
  try {
    player?.loadModule?.('captions');
    player?.setOption?.('captions', 'track', { languageCode: track.languageCode });
  } catch {
    // The player API is undocumented and may change; fall through to the next fallback.
  }
}

/** Reads the segments of the expanded transcript panel, with their timestamps when the panel shows them. */
function readTranscriptPanel(): CaptionText {
  const panel = document.querySelector(
    'ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-searchable-transcript"][visibility="ENGAGEMENT_PANEL_VISIBILITY_EXPANDED"]',
  );
  if (!panel) return EMPTY_CAPTIONS;
  const rows = panel.querySelectorAll('ytd-transcript-segment-renderer');
  if (rows.length > 0) {
    // Unverified selectors: rows without a readable timestamp make the whole result drop its cue times.
    const lines = Array.from(rows, (row) => ({
      text: row.querySelector('.segment-text')?.textContent ?? '',
      start: parseTimestamp(row.querySelector('.segment-timestamp')?.textContent ?? ''),
    }));
    const timed = lines.every((line) => line.start !== null);
    const captions = joinCues(lines.map((line) => ({ text: line.text, start: line.start ?? 0 })));
    return timed ? captions : { text: captions.text, cues: [] };
  }
  // Newer panel markup: text only.
  const segments = panel.querySelectorAll('transcript-segment-view-model span.yt-core-attributed-string');
  return { text: joinCues(Array.from(segments, (el) => ({ text: el.textContent ?? '', start: 0 }))).text, cues: [] };
}

/** Opens the transcript panel from the description on watch pages and reads it. */
async function readTranscriptFromDom(): Promise<CaptionText> {
  if (location.pathname.startsWith('/shorts/')) return EMPTY_CAPTIONS;
  const alreadyOpen = readTranscriptPanel();
  if (alreadyOpen.text) return alreadyOpen;
  // The transcript button only exists once the description is expanded.
  const expand = document.querySelector('ytd-text-inline-expander #expand') as HTMLElement | null;
  expand?.click();
  const button = await waitFor(
    () => document.querySelector('ytd-video-description-transcript-section-renderer button') as HTMLElement | null,
    PANEL_WAIT_MS,
  );
  button?.click();
  return (await waitFor(() => {
    const captions = readTranscriptPanel();
    return captions.text ? captions : null;
  }, PANEL_WAIT_MS)) ?? EMPTY_CAPTIONS;
}

const env: TranscriptEnv = {
  waitFor,
  getPlayerResponse: readPlayerResponse,
  fetchCaptionText: (url) => fetchCaptionText(url, location.origin),
  getCapturedUrl: (videoId) => captured.get(videoId),
  refreshCaptured: scanResourceTiming,
  triggerCaptionLoad,
  readTranscriptFromDom,
  debug,
};

/** Answers one transcript request from the isolated content script. */
async function handleRequest(message: TranscriptRequestMessage) {
  let result: TranscriptResponse;
  try {
    result = await getTranscript(message.videoId, env);
  } catch {
    result = { ok: false, reason: 'gated' };
  }
  // The page may have navigated while we waited; the receiver also checks the video ID.
  const reply: TranscriptResponseMessage = {
    source: WINDOW_SOURCE,
    type: 'transcript-response',
    requestId: message.requestId,
    videoId: message.videoId,
    result,
  };
  window.postMessage(reply, location.origin);
}

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    hookNetwork();
    window.addEventListener('message', (event) => {
      const data = event.data as Partial<TranscriptRequestMessage> | null;
      if (event.source !== window || data?.source !== WINDOW_SOURCE || data.type !== 'transcript-request') return;
      if (typeof data.requestId !== 'string' || !isVideoId(data.videoId)) return;
      void handleRequest(data as TranscriptRequestMessage);
    });
  },
});
