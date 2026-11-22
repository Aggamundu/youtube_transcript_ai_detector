// Matches the classifier's own minimum (ai-text-detector server.py MIN_WORDS), below which it gives no verdict.
export const MIN_WORDS = 150;
export const MAX_CHARS = 100_000;

export type GateResult =
  | { ok: false; reason: 'language' | 'too-short'; wordCount: number }
  | { ok: true; wordCount: number };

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

/** Decides whether a transcript is long enough and in a supported language to be scored. */
export function gateTranscript(cleanText: string, lang: string): GateResult {
  const wordCount = countWords(cleanText);
  if (!isEnglish(lang)) return { ok: false, reason: 'language', wordCount };
  if (wordCount < MIN_WORDS) return { ok: false, reason: 'too-short', wordCount };
  return { ok: true, wordCount };
}
