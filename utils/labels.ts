import { formatPercent } from './chunks';
import type { Band, BadgeState, ChunkScore, TranscriptFailure, Verdict } from './types';

export const DISCLAIMER =
  "Scores estimate how much the writing resembles AI-written scripts. They aren't proof of how a script was made.";

/** Verdict label for a band: likely AI-written, unclear, or likely human-written. */
export function bandLabel(band: Band): string {
  switch (band) {
    case 'few':
      return 'Likely human-written';
    case 'some':
      return 'Possibly AI-written';
    case 'many':
      return 'Likely AI-written';
    case 'insufficient':
      return 'Not enough to judge';
  }
}

/** Short label for a band, used in the breakdown and the header pill. */
export function sectionLabel(band: Exclude<Band, 'insufficient'>): string {
  return band === 'many' ? 'Likely AI' : band === 'some' ? 'Possibly AI' : 'Likely human';
}

// Shown in the verdict card for one-section videos, which caused every false flag on the 26,670-video human test set.
export const TOO_SHORT_NOTE = 'Too short to be sure: this video has only one section of speech.';

/** True for a scored video with only one section, whose verdict is too short to be sure of either way. */
export function isTooShortToBeSure(verdict: Verdict): boolean {
  return verdict.band !== 'insufficient' && verdict.chunks?.length === 1;
}

/** Band whose colour the verdict card, header pill and launcher dot use: amber ("some") for one-section videos. */
export function displayBand(verdict: Verdict): Band {
  return isTooShortToBeSure(verdict) ? 'some' : verdict.band;
}

/** Explains in one sentence why no verdict is possible. */
export function insufficientReason(verdict: Verdict): string {
  return verdict.reason === 'language'
    ? 'Only English transcripts are supported for now.'
    : `Only ${verdict.wordCount} words of speech were found, too few to judge.`;
}

/** Explains in one sentence why a transcript could not be read. */
export function failureReason(reason: TranscriptFailure): string {
  switch (reason) {
    case 'none':
      return 'This video has no captions to analyze.';
    case 'login':
      return 'YouTube requires sign-in to read this video.';
    case 'pending':
      return 'The video data took too long to load. Try again.';
    case 'wrong-video':
      return 'The page changed while checking. Try again.';
    case 'gated':
      return 'YouTube did not provide the captions for this video.';
  }
}

/** Says how many sections reached the highest band, e.g. "2 of 6 sections high". */
export function chunkSummary(chunks: ChunkScore[]): string {
  const high = chunks.filter((c) => c.band === 'many').length;
  return `${high} of ${chunks.length} section${chunks.length === 1 ? '' : 's'} high`;
}

// Shown above the section breakdown: one ~350-word section is noisier than the average of all of them, and only the
// overall verdict's false-flag rate was measured (ai-text-detector, 30k human set).
export const SECTION_NOTE =
  "The overall verdict combines every section and is more reliable than any single section's score.";

export const PAUSED_MESSAGE = 'Checks are paused right now. Try again later.';

/** Formats when the daily limits reset (midnight UTC, see server/src/limits.ts) as a local time like "5:00 PM". */
export function quotaResetTime(now = new Date()): string {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/** Explains that the daily check limit was reached and when it resets. */
export function quotaMessage(now = new Date()): string {
  return `Daily check limit reached. It resets at ${quotaResetTime(now)}.`;
}

/** One-line summary of a badge state, used as the Shorts launcher's label. */
export function describeState(state: BadgeState): string {
  switch (state.phase) {
    case 'idle':
    case 'loading':
      return 'Checking…';
    case 'result':
      return state.verdict.band === 'insufficient'
        ? `${bandLabel('insufficient')}. ${insufficientReason(state.verdict)}`
        : `${bandLabel(state.verdict.band)}${
            state.verdict.probability !== undefined ? `, ${formatPercent(state.verdict.probability)}` : ''
          }`;
    case 'unavailable':
      return failureReason(state.reason);
    case 'quota':
      return quotaMessage();
    case 'paused':
      return PAUSED_MESSAGE;
    case 'error':
      return `Something went wrong: ${state.message}`;
  }
}
