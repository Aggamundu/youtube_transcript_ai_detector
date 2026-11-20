import type { ApiChunk, Band, ChunkScore } from './types';

// Cut-offs on the classifier probability; keep in sync with PROBABILITY_BANDS in server/src/analysis.ts.
// `many` is the detector's calibrated threshold, `some` the start of the "unclear" zone.
export const CHUNK_BANDS = { some: 0.1, many: 0.5 };
export const MAX_CHUNKS = 200;
export const EXCERPT_WORDS = 60;

/** Maps a classifier probability to a band using the placeholder cut-offs. */
export function probabilityToBand(probability: number): Exclude<Band, 'insufficient'> {
  if (probability >= CHUNK_BANDS.many) return 'many';
  if (probability >= CHUNK_BANDS.some) return 'some';
  return 'few';
}

/** Returns the probability if it is a finite number in 0-1, else undefined. */
export function sanitizeProbability(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

/** Validates untrusted chunk scores from the backend, keeping only well-formed in-range chunks in word order. */
export function sanitizeChunks(value: unknown, wordCount: number): ApiChunk[] {
  if (!Array.isArray(value)) return [];
  const chunks: ApiChunk[] = [];
  for (const item of value.slice(0, MAX_CHUNKS)) {
    const start = item?.start;
    const end = item?.end;
    const probability = sanitizeProbability(item?.probability);
    if (!Number.isInteger(start) || !Number.isInteger(end) || probability === undefined) continue;
    if (start < 0 || end <= start || end > wordCount) continue;
    chunks.push({ start, end, probability });
  }
  return chunks.sort((a, b) => a.start - b.start);
}

export const MAX_CUES = 50_000;

/** Validates untrusted caption cue offsets: finite, non-negative, ascending and inside the text; returns [] if any are not. */
export function sanitizeCues(value: unknown, textLength: number): [number, number][] {
  if (!Array.isArray(value) || value.length > MAX_CUES) return [];
  let lastOffset = -1;
  for (const cue of value) {
    if (!Array.isArray(cue) || cue.length !== 2) return [];
    const [offset, time] = cue;
    if (!Number.isInteger(offset) || offset <= lastOffset || offset >= textLength) return [];
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) return [];
    lastOffset = offset;
  }
  return value as [number, number][];
}

/**
 * Maps caption cues to word positions in the cleaned transcript: returns [first word index, seconds] per cue,
 * or null when the per-cue word counts don't add up to the cleaned text (so times would be misaligned).
 */
export function cueWordStarts(
  rawText: string,
  cues: [number, number][],
  clean: (text: string) => string,
): [number, number][] | null {
  if (cues.length === 0) return null;
  const starts: [number, number][] = [];
  let words = countCleanWords(clean(rawText.slice(0, cues[0]![0])));
  for (let i = 0; i < cues.length; i++) {
    const [offset, time] = cues[i]!;
    const next = cues[i + 1]?.[0] ?? rawText.length;
    starts.push([words, time]);
    words += countCleanWords(clean(rawText.slice(offset, next)));
  }
  return words === countCleanWords(clean(rawText)) ? starts : null;
}

/** Counts words in text that has already been cleaned to single spaces. */
function countCleanWords(text: string): number {
  return text === '' ? 0 : text.split(' ').length;
}

/** Returns the start time of the cue containing a word, using [first word index, seconds] pairs. */
export function timeAtWord(starts: [number, number][], word: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid]![0] <= word) lo = mid;
    else hi = mid - 1;
  }
  return starts[lo]![1];
}

/** Attaches an excerpt, a band and (when cue times are known) start and end times to each chunk. */
export function buildChunkScores(
  cleanText: string,
  chunks: ApiChunk[],
  wordStarts: [number, number][] | null = null,
): ChunkScore[] {
  const words = cleanText === '' ? [] : cleanText.split(' ');
  return chunks.map((chunk, i) => {
    const cutoff = Math.min(chunk.end, chunk.start + EXCERPT_WORDS);
    const next = chunks[i + 1];
    return {
      ...chunk,
      band: probabilityToBand(chunk.probability),
      excerpt: words.slice(chunk.start, cutoff).join(' '),
      truncated: cutoff < chunk.end,
      ...(wordStarts && {
        startTime: timeAtWord(wordStarts, chunk.start),
        ...(next && { endTime: timeAtWord(wordStarts, next.start) }),
      }),
    };
  });
}

/** Formats seconds as a video timestamp such as "4:05" or "1:02:03". */
export function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Formats a probability as a whole percentage such as "82%". */
export function formatPercent(probability: number): string {
  return `${Math.round(probability * 100)}%`;
}
