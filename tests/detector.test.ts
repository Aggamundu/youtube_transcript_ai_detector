import { describe, expect, it } from 'vitest';
import { detectorToResult, probabilityConfidence } from '../server/src/analysis';
import { probabilityToBand } from '../utils/chunks';

const reply = (score: number, chunks: unknown[] = []) => ({
  verdict: score >= 0.5 ? 'ai' : 'human',
  score,
  threshold: 0.5,
  n_words: 700,
  model: 'round3',
  chunks,
});

describe('detector reply mapping', () => {
  it('bands the video score at the calibrated cut-offs', () => {
    expect(detectorToResult(reply(0.0003), 700)?.band).toBe('few');
    expect(detectorToResult(reply(0.49), 700)?.band).toBe('few');
    expect(detectorToResult(reply(0.5), 700)?.band).toBe('many');
    expect(detectorToResult(reply(0.5), 700)?.modelVersion).toBe('detector/round3');
  });

  it('keeps valid word-range chunks and drops bad ones', () => {
    const r = detectorToResult(
      reply(0.9, [
        { index: 0, start: 0, end: 350, score: 0.95 },
        { index: 1, start: 350, end: 700, score: 0.85 },
        { index: 2, start: 650, end: 900, score: 0.5 },
        { index: 3, start: 0, end: 10, score: 2 },
      ]),
      700,
    );
    expect(r?.chunks).toEqual([
      { start: 0, end: 350, probability: 0.95 },
      { start: 350, end: 700, probability: 0.85 },
    ]);
    expect(r?.signals).toEqual([]);
  });

  it('rejects too-short or malformed replies', () => {
    expect(detectorToResult({ verdict: 'too_short', score: null, chunks: [] }, 100)).toBeNull();
    expect(detectorToResult({ score: 'x' }, 700)).toBeNull();
    expect(detectorToResult(null, 700)).toBeNull();
  });

  it('is only confident far from the cut-offs', () => {
    expect(probabilityConfidence(0.001)).toBe('high');
    expect(probabilityConfidence(0.05)).toBe('medium');
    expect(probabilityConfidence(0.3)).toBe('medium');
    expect(probabilityConfidence(0.7)).toBe('medium');
    expect(probabilityConfidence(0.99)).toBe('high');
  });

  it('sections use the same cut-offs as the server', () => {
    expect(probabilityToBand(0.1)).toBe('few');
    expect(probabilityToBand(0.49)).toBe('few');
    expect(probabilityToBand(0.5)).toBe('many');
  });
});
