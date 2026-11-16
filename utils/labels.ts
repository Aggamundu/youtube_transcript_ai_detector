import type { Band, BadgeState, TranscriptFailure, Verdict } from './types';

export const DISCLAIMER = "This transcript has patterns common in AI-assisted scripts. This isn't proof.";

/** Short label for a verdict band. */
export function bandLabel(band: Band): string {
  switch (band) {
    case 'few':
      return 'Few AI-style signals';
    case 'some':
      return 'Some AI-style signals';
    case 'many':
      return 'Many AI-style signals';
    case 'insufficient':
      return 'Insufficient data';
  }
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

/** One-line summary of a badge state, used by the popup. */
export function describeState(state: BadgeState): string {
  switch (state.phase) {
    case 'idle':
    case 'consent':
      return 'Not checked yet.';
    case 'loading':
      return 'Checking…';
    case 'result':
      return state.verdict.band === 'insufficient'
        ? `${bandLabel('insufficient')}. ${insufficientReason(state.verdict)}`
        : `${bandLabel(state.verdict.band)} (${state.verdict.confidence} confidence)`;
    case 'unavailable':
      return failureReason(state.reason);
    case 'quota':
      return 'Check limit reached for now. Try again later.';
    case 'error':
      return `Something went wrong: ${state.message}`;
  }
}
