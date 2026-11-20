export interface CaptionTrack {
  baseUrl: string;
  languageCode: string;
  kind?: string;
}

interface Json3Event {
  tStartMs?: number;
  segs?: { utf8?: string }[];
}

/** Caption text plus where each caption line starts: [character offset into text, start time in seconds]. */
export interface CaptionText {
  text: string;
  cues: [number, number][];
}

export const EMPTY_CAPTIONS: CaptionText = { text: '', cues: [] };

/** Joins caption lines with spaces, recording each line's character offset and start time. */
export function joinCues(lines: { text: string; start: number }[]): CaptionText {
  let text = '';
  const cues: [number, number][] = [];
  for (const line of lines) {
    const clean = line.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (text) text += ' ';
    cues.push([text.length, line.start]);
    text += clean;
  }
  return { text, cues };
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

/** Fetches a caption URL as json3 and returns its text and cue times, or empty captions when unusable. */
export async function fetchCaptionText(
  url: string,
  origin: string,
  fetchFn: typeof fetch = fetch,
): Promise<CaptionText> {
  try {
    const response = await fetchFn(toJson3Url(url, origin), { credentials: 'include' });
    if (!response.ok) return EMPTY_CAPTIONS;
    const body = await response.text();
    return body ? parseJson3Cues(JSON.parse(body)) : EMPTY_CAPTIONS;
  } catch {
    return EMPTY_CAPTIONS;
  }
}

/** Parses a json3 caption document into text plus the start time of each caption line. */
export function parseJson3Cues(data: unknown): CaptionText {
  const events = (data as { events?: Json3Event[] } | null)?.events;
  if (!Array.isArray(events)) return EMPTY_CAPTIONS;
  return joinCues(
    events.map((event) => ({
      text: (event.segs ?? []).map((seg) => seg.utf8 ?? '').join(''),
      start: Number.isFinite(event.tStartMs) ? (event.tStartMs as number) / 1000 : 0,
    })),
  );
}

/** Joins the segments of a json3 caption document into plain text. */
export function parseJson3(data: unknown): string {
  return parseJson3Cues(data).text;
}

/** Parses a transcript-panel timestamp such as "1:05" or "1:02:03" into seconds, or null if malformed. */
export function parseTimestamp(label: string): number | null {
  const parts = label.trim().split(':');
  if (parts.length < 2 || parts.length > 3 || !parts.every((p) => /^\d{1,2}$/.test(p))) return null;
  return parts.reduce((total, part) => total * 60 + Number(part), 0);
}
