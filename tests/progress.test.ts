import { describe, expect, it } from 'vitest';
import {
  currentSection,
  estimateSections,
  expectedScoringMs,
  loadingPercent,
  loadingStepLabel,
} from '@/utils/progress';

describe('loadingPercent', () => {
  it('starts each step at its own floor', () => {
    expect(loadingPercent('captions', 0)).toBe(0);
    expect(loadingPercent('scoring', 0)).toBe(35);
    expect(loadingPercent('scoring', 0, 9)).toBe(35);
  });

  it('rises over time but never reaches the step cap', () => {
    const early = loadingPercent('scoring', 1_000);
    const late = loadingPercent('scoring', 20_000);
    expect(late).toBeGreaterThan(early);
    expect(loadingPercent('captions', 60_000)).toBeLessThan(35);
    expect(loadingPercent('scoring', 600_000)).toBeLessThan(95);
    expect(loadingPercent('scoring', 600_000, 30)).toBeLessThan(95);
  });

  it('paces scoring by the number of sections', () => {
    // After 5 s, a 2-section video is nearly done while a 30-section one has a long way to go.
    expect(loadingPercent('scoring', 5_000, 2)).toBeGreaterThan(loadingPercent('scoring', 5_000, 30));
    // At the expected time the bar is well along but not finished.
    const atExpected = loadingPercent('scoring', expectedScoringMs(9), 9);
    expect(atExpected).toBeGreaterThan(80);
    expect(atExpected).toBeLessThan(95);
  });

  it('treats a clock that went backwards as no time elapsed', () => {
    expect(loadingPercent('captions', -500)).toBe(0);
  });
});

describe('estimateSections', () => {
  it('matches the server: about 350 words per section, at least one', () => {
    expect(estimateSections(150)).toBe(1);
    expect(estimateSections(500)).toBe(1);
    expect(estimateSections(1_000)).toBe(3);
    expect(estimateSections(3_150)).toBe(9);
  });
});

describe('loadingStepLabel', () => {
  it('names the step and the number of sections', () => {
    expect(loadingStepLabel('captions')).toBe('Reading captions…');
    expect(loadingStepLabel('scoring')).toBe('Scoring script…');
    expect(loadingStepLabel('scoring', 1)).toBe('Scoring 1 section…');
    expect(loadingStepLabel('scoring', 9, 0)).toBe('Scoring section 1 of 9…');
  });

  it('counts the section up as the bar fills, never past the last one', () => {
    const seen = [0, 2_000, 4_000, 6_000, 9_000, 15_000].map((ms) => currentSection(9, ms));
    expect(seen[0]).toBe(1);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(seen.at(-1)).toBe(9);
    expect(currentSection(9, 600_000)).toBe(9);
    expect(loadingStepLabel('scoring', 9, expectedScoringMs(9))).toMatch(/^Scoring section [6-9] of 9…$/);
  });

  it('stays on the last section while a slow check finishes', () => {
    expect(loadingStepLabel('scoring', 9, 120_000)).toBe('Scoring section 9 of 9…');
  });
});
