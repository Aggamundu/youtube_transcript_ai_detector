export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

interface Json3Event {
  segs?: { utf8?: string }[];
}

/** Returns true for a caption track that is YouTube's auto-generated speech recognition. */
export function isAsr(track: CaptionTrack): boolean {
  return track.kind === 'asr';
}

/** Picks the track most likely to hold the spoken script: English manual, English ASR, then any manual, then any ASR. */
export function pickCaptionTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const english = (t: CaptionTrack) => /^en(-|$)/i.test(t.languageCode);
  return (
    tracks.find((t) => english(t) && !isAsr(t)) ??
    tracks.find((t) => english(t) && isAsr(t)) ??
    tracks.find((t) => !isAsr(t)) ??
    tracks.find(isAsr) ??
    null
  );
}

/** Returns true when a URL is a YouTube caption request. */
export function isTimedtextUrl(url: string): boolean {
  return url.includes('/api/timedtext');
}

/** Builds a json3 caption URL from a track or captured request URL. */
export function toJson3Url(url: string, origin: string): string {
  const parsed = new URL(url, origin);
  parsed.searchParams.set('fmt', 'json3');
  return parsed.toString();
}

/** Returns the video ID and absolute URL of a signed caption request (one carrying `pot`), or null for anything else. */
export function parseCaptionRequest(url: string, origin: string): { videoId: string; url: string } | null {
  if (!isTimedtextUrl(url)) return null;
  try {
    const parsed = new URL(url, origin);
    const videoId = parsed.searchParams.get('v');
    return videoId && parsed.searchParams.has('pot') ? { videoId, url: parsed.toString() } : null;
  } catch {
    return null;
  }
}

/** Fetches a caption URL as json3 and returns its text, or an empty string when the response is empty or unusable. */
export async function fetchCaptionText(url: string, origin: string, fetchFn: typeof fetch = fetch): Promise<string> {
  try {
    const response = await fetchFn(toJson3Url(url, origin), { credentials: 'include' });
    if (!response.ok) return '';
    const body = await response.text();
    return body ? parseJson3(JSON.parse(body)) : '';
  } catch {
    return '';
  }
}

/** Joins the segments of a json3 caption document into plain text. */
export function parseJson3(data: unknown): string {
  const events = (data as { events?: Json3Event[] } | null)?.events;
  if (!Array.isArray(events)) return '';
  return events
    .map((event) => (event.segs ?? []).map((seg) => seg.utf8 ?? '').join(''))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
}
