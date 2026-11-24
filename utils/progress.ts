import type { LoadingStep } from './types';

/**
 * The check reports no real progress, only which step it is on, so the bar is an estimate: each step eases from its
 * start towards its cap and never reaches it, and the jump to the next step (or the result) is the real milestone.
 * Once the transcript is read, the scoring step is paced by how many sections the server will score.
 */
const STEPS: Record<LoadingStep, { from: number; to: number; tauMs: number }> = {
  captions: { from: 0, to: 35, tauMs: 2_500 },
  scoring: { from: 35, to: 95, tauMs: 6_000 },
};

/** Words per section, as in the server (ai-text-detector server.py CHUNK_WORDS). */
const SECTION_WORDS = 350;
/** Round trip through the Worker and its cache, before any scoring. */
const REQUEST_MS = 2_000;
/** Scoring one section on the running container (~0.8 s on 2 vCPU, measured; see server/src/detector.ts). */
const SECTION_MS = 800;

/** Number of sections the server will score, as its text.chunk_words decides it: round(words / 350), at least 1. */
export function estimateSections(wordCount: number): number {
  return Math.max(1, Math.round(wordCount / SECTION_WORDS));
}

/** Expected scoring time on a running container for this many sections. */
export function expectedScoringMs(sections: number): number {
  return REQUEST_MS + SECTION_MS * sections;
}

/**
 * Estimated percent done (0-94, whole number) for a step that started `elapsedMs` ago. With `sections`, scoring eases
 * over its expected time (about 86% of the way through the step when that time is up) instead of a fixed pace.
 */
export function loadingPercent(step: LoadingStep, elapsedMs: number, sections?: number): number {
  const { from, to } = STEPS[step];
  // Clamped below the cap, since the exponential rounds to exactly 1 after a long wait.
  return Math.min(to - 1, Math.floor(from + (to - from) * stepFraction(step, elapsedMs, sections)));
}

/** How far through a step the estimate is, from 0 towards (never reaching) 1. */
function stepFraction(step: LoadingStep, elapsedMs: number, sections?: number): number {
  const tauMs = step === 'scoring' && sections ? expectedScoringMs(sections) / 2 : STEPS[step].tauMs;
  return 1 - Math.exp(-Math.max(0, elapsedMs) / tauMs);
}

/**
 * The section the estimate says is being scored (1-based), moving with the bar. It is an estimate like the bar: the
 * server scores the whole transcript in one request and reports nothing until it is done.
 */
export function currentSection(sections: number, elapsedMs: number): number {
  return Math.min(sections, Math.floor(stepFraction('scoring', elapsedMs, sections) * sections) + 1);
}

/** Short description of the running step, shown under the bar. */
export function loadingStepLabel(step: LoadingStep, sections?: number, elapsedMs = 0): string {
  if (step === 'captions') return 'Reading captions…';
  if (sections === 1) return 'Scoring 1 section…';
  if (sections) return `Scoring section ${currentSection(sections, elapsedMs)} of ${sections}…`;
  return 'Scoring script…';
}
