import { describe, expect, it } from 'vitest';
import { detectorToResult, hashTranscript, probabilityToBand, videoBand } from '../server/src/analysis';

describe('server analysis', () => {
  it('maps classifier probabilities to bands', () => {
    expect(probabilityToBand(0.05)).toBe('few');
    expect(probabilityToBand(0.2)).toBe('few');
    expect(probabilityToBand(0.9)).toBe('many');
  });

  it('converts a classifier reply, keeping only valid chunks', () => {
    const result = detectorToResult(
      {
        verdict: 'ai',
        score: 0.93,
        model: 'round3',
        chunks: [
          { start: 0, end: 350, score: 0.9 },
          { start: 350, end: 9999, score: 0.5 },
          { start: 350, end: 400, score: 2 },
        ],
      },
      400,
    );
    // Only one valid section survives, so the high score gets the softer short-video band.
    expect(result).toMatchObject({ band: 'some', probability: 0.93, modelVersion: 'detector/round3' });
    expect(result?.chunks).toEqual([{ start: 0, end: 350, probability: 0.9 }]);
  });

  it('gives "Likely AI" only to videos with at least two sections', () => {
    expect(videoBand(0.9, 1)).toBe('some');
    expect(videoBand(0.9, 2)).toBe('many');
    expect(videoBand(0.3, 1)).toBe('few');
    const two = detectorToResult(
      { score: 0.8, chunks: [{ start: 0, end: 350, score: 0.7 }, { start: 350, end: 700, score: 0.9 }] },
      700,
    );
    expect(two?.band).toBe('many');
    // Without per-section scores, the section count comes from the word count.
    expect(detectorToResult({ score: 0.8 }, 300)?.band).toBe('some');
    expect(detectorToResult({ score: 0.8 }, 800)?.band).toBe('many');
  });

  it('rejects unusable and too-short classifier replies', () => {
    expect(detectorToResult({ verdict: 'too_short', score: null, chunks: [] }, 10)).toBeNull();
    expect(detectorToResult({ score: 'x' }, 10)).toBeNull();
    expect(detectorToResult(null, 10)).toBeNull();
  });

  it('hashes transcripts consistently', async () => {
    expect(await hashTranscript('Hello   World')).toBe(await hashTranscript('hello world'));
  });
});
