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

/** How long to wait for the description's "Show transcript" button. */
const PANEL_WAIT_MS = 5_000;
/** How long to wait for the panel's lines once it is opened (they took ~0.3 s for a 19-minute video). */
const PANEL_LOAD_MS = 10_000;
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

/** Returns the watch page's player element when it exposes the player API. */
function getPlayerElement(): any {
  const el = document.querySelector('#movie_player') as any;
  return el?.getPlayerResponse ? el : null;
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

// Transcript lines in both panel versions: the older ytd-transcript-segment-renderer, and the newer
// transcript-segment-view-model (checked on youtube.com 2026-11-24), whose panel has no target-id and sits
// under an "In this video" header with Chapters / Transcript tabs.
const SEGMENT = 'ytd-transcript-segment-renderer, transcript-segment-view-model';
const SEGMENT_TEXT = '.segment-text, span[role="text"], span.yt-core-attributed-string';
const SEGMENT_TIME = '.segment-timestamp, .ytwTranscriptSegmentViewModelTimestamp';
const PANEL_CLOSE = 'button[aria-label="Close"], button[aria-label="Close transcript"]';

/** The open engagement panel that shows transcript lines, in either panel version. */
function findTranscriptPanel(): Element | null {
  const panels = document.querySelectorAll('ytd-engagement-panel-section-list-renderer');
  return (
    Array.from(panels).find(
      (panel) =>
        panel.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_EXPANDED' && panel.querySelector(SEGMENT),
    ) ?? null
  );
}

/** Reads the lines of the open transcript panel, with their timestamps when every line has one. */
function readTranscriptPanel(): CaptionText {
  const panel = findTranscriptPanel();
  if (!panel) return EMPTY_CAPTIONS;
  const lines = Array.from(panel.querySelectorAll(SEGMENT), (row) => ({
    text: row.querySelector(SEGMENT_TEXT)?.textContent ?? '',
    start: parseTimestamp(row.querySelector(SEGMENT_TIME)?.textContent ?? ''),
  }));
  const timed = lines.length > 0 && lines.every((line) => line.start !== null);
  const captions = joinCues(lines.map((line) => ({ text: line.text, start: line.start ?? 0 })));
  return timed ? captions : { text: captions.text, cues: [] };
}

/**
 * Opens the transcript panel from the description and reads it. A panel the extension opened is closed again (and the
 * description collapsed) afterwards, so it doesn't stay open under the card; one the viewer opened is left alone.
 */
async function readTranscriptFromDom(): Promise<CaptionText> {
  const alreadyOpen = readTranscriptPanel();
  if (alreadyOpen.text) return alreadyOpen;
  // The transcript button only exists once the description is expanded.
  const expand = document.querySelector('ytd-text-inline-expander #expand') as HTMLElement | null;
  const expandedByUs = !!expand && expand.offsetParent !== null;
  expand?.click();
  const button = await waitFor(
    () => document.querySelector('ytd-video-description-transcript-section-renderer button') as HTMLElement | null,
    PANEL_WAIT_MS,
  );
  button?.click();
  // Wait until the line count stops changing, so a panel still filling in isn't read half-way.
  let lastCount = -1;
  const captions =
    (await waitFor(() => {
      const count = findTranscriptPanel()?.querySelectorAll(SEGMENT).length ?? 0;
      const settled = count > 0 && count === lastCount;
      lastCount = count;
      if (!settled) return null;
      const read = readTranscriptPanel();
      return read.text ? read : null;
    }, PANEL_LOAD_MS)) ?? EMPTY_CAPTIONS;
  if (button) (findTranscriptPanel()?.querySelector(PANEL_CLOSE) as HTMLElement | null)?.click();
  if (expandedByUs) (document.querySelector('ytd-text-inline-expander #collapse') as HTMLElement | null)?.click();
  return captions;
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
