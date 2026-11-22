// Pure helpers for the Worker: turning the trained classifier's reply into a result, mock results, and cache hashing.

export type Band = 'few' | 'some' | 'many';

export interface Signal {
  quote: string;
  reason: string;
}

export interface AnalysisResult {
  band: Band;
  signals: Signal[];
  modelVersion: string;
  /** Whole-transcript probability (0-1); set once the trained classifier serves results. */
  probability?: number;
  /** Per-chunk probabilities as word ranges of the submitted text (split on whitespace). */
  chunks?: { start: number; end: number; probability: number }[];
}

// Cut-off on the classifier probability; keep in sync with CHUNK_BANDS in utils/chunks.ts.
// `many` is the detector's threshold (ai-text-detector runs/round4: 0 of 10,555 multi-section final-test human
// videos flagged, ~95% of AI from models it never saw caught). There is deliberately no "unclear" band in between: only this threshold is backed by data.
// The one softer band, "some", is for short videos above it (see MIN_SECTIONS_FOR_MANY).
export const PROBABILITY_BANDS = { many: 0.5 };
// The classifier was trained on ~350-word chunks (see ai-text-detector/scripts/chunk_transcripts.py).
export const CHUNK_WORDS = 350;

// A "Likely AI" verdict needs at least this many ~350-word sections. On the 26,670-video human test set
// (ai-text-detector, round 4), every video scoring >= 0.5 had a single section; videos with 2+ sections had none.
// A one-section video above the cut-off gets the softer "some" band instead.
export const MIN_SECTIONS_FOR_MANY = 2;

/** Maps a classifier probability to a band (used per section). */
export function probabilityToBand(probability: number): Exclude<Band, 'some'> {
  return probability >= PROBABILITY_BANDS.many ? 'many' : 'few';
}

/** Band for a whole video: like probabilityToBand, but softened to "some" when there is too little speech. */
export function videoBand(probability: number, sections: number): Band {
  const band = probabilityToBand(probability);
  return band === 'many' && sections < MIN_SECTIONS_FOR_MANY ? 'some' : band;
}

/** Splits a word count into ~CHUNK_WORDS ranges, folding a short tail into the previous chunk. */
export function chunkWordRanges(wordCount: number, size = CHUNK_WORDS): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (let start = 0; start < wordCount; start += size) ranges.push({ start, end: Math.min(start + size, wordCount) });
  const last = ranges[ranges.length - 1];
  if (ranges.length > 1 && last && last.end - last.start < size / 3) {
    ranges.pop();
    ranges[ranges.length - 1]!.end = wordCount;
  }
  return ranges;
}

/** Converts an untrusted ai-text-detector POST /score reply into a result; returns null if unusable or too short. */
export function detectorToResult(raw: any, wordCount: number): AnalysisResult | null {
  const probability = raw?.score;
  if (raw?.verdict === 'too_short' || typeof probability !== 'number' || !(probability >= 0 && probability <= 1)) {
    return null;
  }
  const chunks: { start: number; end: number; probability: number }[] = [];
  for (const c of Array.isArray(raw.chunks) ? raw.chunks : []) {
    const { start, end, score } = c ?? {};
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > wordCount) continue;
    if (typeof score !== 'number' || !(score >= 0 && score <= 1)) continue;
    chunks.push({ start, end, probability: score });
  }
  const model = typeof raw.model === 'string' ? raw.model.slice(0, 40) : 'unknown';
  const sections = chunks.length || chunkWordRanges(wordCount).length;
  return {
    band: videoBand(probability, sections),
    signals: [],
    modelVersion: `detector/${model}`,
    probability,
    chunks,
  };
}

/** Builds a fake chunked result for dev mock mode, deterministic per transcript so reloads look the same. */
export function mockChunkedResult(text: string): AnalysisResult {
  const words = text.trim().split(/\s+/);
  let seed = words.length;
  /** Small seeded pseudo-random generator so the mock is repeatable. */
  const next = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const chunks = chunkWordRanges(words.length).map((range) => ({
    ...range,
    probability: Math.round(next() * 100) / 100,
  }));
  const probability = chunks.reduce((sum, c) => sum + c.probability, 0) / Math.max(chunks.length, 1);
  return {
    band: videoBand(probability, chunks.length),
    signals: [{ quote: words.slice(0, 8).join(' '), reason: 'Mock result: no model was called' }],
    modelVersion: 'mock',
    probability: Math.round(probability * 100) / 100,
    chunks,
  };
}

/** Normalizes transcript text so the same speech always hashes the same. */
export function normalizeTranscript(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Returns the hex SHA-256 of the normalized transcript. */
export async function hashTranscript(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(normalizeTranscript(text));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
