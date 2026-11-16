import type { CaptionKind, Confidence } from './types';

// Provisional thresholds from the plan; tune them against the labelled evaluation set.
export const MIN_WORDS = 150;
export const LOW_CONFIDENCE_MAX_WORDS = 300;
export const MAX_CHARS = 100_000;

export type GateResult =
  | { ok: false; reason: 'language' | 'too-short'; wordCount: number }
  | { ok: true; wordCount: number; confidenceCap: Confidence };

/** Strips caption artifacts such as [Music] and music notes, and collapses whitespace. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]{0,40}\]/g, ' ')
    .replace(/[♪♫]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Counts whitespace-separated words in already-cleaned text. */
export function countWords(text: string): number {
  return text === '' ? 0 : text.split(' ').length;
}

/** Returns true when a caption language code is English. */
export function isEnglish(lang: string): boolean {
  return /^en(-|$)/i.test(lang);
}

/** Decides whether a transcript is long enough and in a supported language, and how confident a verdict may be. */
export function gateTranscript(cleanText: string, lang: string, kind: CaptionKind): GateResult {
  const wordCount = countWords(cleanText);
  if (!isEnglish(lang)) return { ok: false, reason: 'language', wordCount };
  if (wordCount < MIN_WORDS) return { ok: false, reason: 'too-short', wordCount };
  // Auto-captions lack reliable punctuation, so they never earn high confidence.
  let confidenceCap: Confidence = kind === 'asr' ? 'medium' : 'high';
  if (wordCount < LOW_CONFIDENCE_MAX_WORDS) confidenceCap = 'low';
  return { ok: true, wordCount, confidenceCap };
}

const ORDER: Confidence[] = ['low', 'medium', 'high'];

/** Lowers a confidence level to the cap when it exceeds it. */
export function capConfidence(confidence: Confidence, cap: Confidence): Confidence {
  return ORDER[Math.min(ORDER.indexOf(confidence), ORDER.indexOf(cap))] as Confidence;
}
