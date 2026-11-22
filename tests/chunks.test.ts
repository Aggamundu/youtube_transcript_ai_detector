import { describe, expect, it } from 'vitest';
import { chunkWordRanges, mockChunkedResult, probabilityToBand as serverBand } from '../server/src/analysis';
import { joinCues, parseTimestamp } from '../utils/captions';
import {
  buildChunkScores,
  cueWordStarts,
  EXCERPT_WORDS,
  formatPercent,
  formatTime,
  probabilityToBand,
  sanitizeChunks,
  sanitizeCues,
  sanitizeProbability,
  timeAtWord,
} from '../utils/chunks';
import { bandLabel, chunkSummary, displayBand, isTooShortToBeSure } from '../utils/labels';
import type { Verdict } from '../utils/types';
import { cleanTranscript } from '../utils/transcript-gate';

const text = (n: number) => Array.from({ length: n }, (_, i) => `w${i}`).join(' ');

describe('chunk scores', () => {
  it('bands probabilities the same way on both sides', () => {
    for (const p of [0, 0.49, 0.5, 0.84, 0.85, 1]) expect(probabilityToBand(p)).toBe(serverBand(p));
  });

  it('drops malformed or out-of-range chunks from the backend and sorts the rest', () => {
    const chunks = sanitizeChunks(
      [
        { start: 350, end: 700, probability: 0.9 },
        { start: 0, end: 350, probability: 0.2 },
        { start: 0, end: 900, probability: 0.5 },
        { start: 10, end: 5, probability: 0.5 },
        { start: 0, end: 10, probability: 1.5 },
        { start: '0', end: 10, probability: 0.5 },
        null,
      ],
      700,
    );
    expect(chunks).toEqual([
      { start: 0, end: 350, probability: 0.2 },
      { start: 350, end: 700, probability: 0.9 },
    ]);
    expect(sanitizeChunks('nope', 10)).toEqual([]);
    expect(sanitizeProbability(Number.NaN)).toBeUndefined();
  });

  it('builds capped excerpts from the cleaned text', () => {
    const [chunk] = buildChunkScores(text(400), [{ start: 100, end: 400, probability: 0.9 }]);
    expect(chunk?.excerpt.split(' ')).toHaveLength(EXCERPT_WORDS);
    expect(chunk?.excerpt.startsWith('w100 ')).toBe(true);
    expect(chunk?.truncated).toBe(true);
    expect(chunk?.band).toBe('many');
  });

  it('summarises and formats', () => {
    const scores = buildChunkScores(text(20), [
      { start: 0, end: 10, probability: 0.9 },
      { start: 10, end: 20, probability: 0.1 },
    ]);
    expect(chunkSummary(scores)).toBe('1 of 2 sections high');
    expect(formatPercent(0.826)).toBe('83%');
  });
});

describe('section timestamps', () => {
  // Three caption lines; the middle one holds only a [Music] tag that cleaning removes.
  const lines = [
    { text: 'one two three', start: 0 },
    { text: '[Music]', start: 4 },
    { text: 'four  five six seven', start: 9.5 },
  ];

  it('maps caption cues to word positions in the cleaned text', () => {
    const { text, cues } = joinCues(lines);
    const starts = cueWordStarts(text, sanitizeCues(cues, text.length), cleanTranscript);
    expect(starts).toEqual([
      [0, 0],
      [3, 4],
      [3, 9.5],
    ]);
    expect(timeAtWord(starts!, 2)).toBe(0);
    // The empty [Music] cue shares word 3 with the next line; the later cue wins.
    expect(timeAtWord(starts!, 3)).toBe(9.5);
    expect(timeAtWord(starts!, 6)).toBe(9.5);
  });

  it('gives each chunk a start time and, except the last, an end time', () => {
    const { text, cues } = joinCues(lines);
    const clean = cleanTranscript(text);
    const scores = buildChunkScores(
      clean,
      [
        { start: 0, end: 4, probability: 0.9 },
        { start: 4, end: 7, probability: 0.1 },
      ],
      cueWordStarts(text, cues, cleanTranscript),
    );
    expect(scores.map((s) => [s.startTime, s.endTime])).toEqual([
      [0, 9.5],
      [9.5, undefined],
    ]);
  });

  it('drops cue times that are malformed or do not line up', () => {
    expect(sanitizeCues([[5, 1], [2, 3]], 100)).toEqual([]);
    expect(sanitizeCues([[0, -1]], 100)).toEqual([]);
    expect(sanitizeCues([[200, 1]], 100)).toEqual([]);
    expect(sanitizeCues('x', 100)).toEqual([]);
    expect(cueWordStarts('a b c', [], cleanTranscript)).toBeNull();
    // A cue offset in the middle of a word splits it in two, so the counts no longer add up.
    expect(cueWordStarts('abc def', [[0, 0], [1, 2]], cleanTranscript)).toBeNull();
  });

  it('formats and parses timestamps', () => {
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(3723.9)).toBe('1:02:03');
    expect(parseTimestamp(' 1:05 ')).toBe(65);
    expect(parseTimestamp('1:02:03')).toBe(3723);
    expect(parseTimestamp('soon')).toBeNull();
  });
});

describe('verdict labels', () => {
  it('labels the two bands', () => {
    expect(bandLabel('many')).toBe('Likely AI-written');
    expect(bandLabel('few')).toBe('Likely human-written');
  });

  it('shows any one-section video in amber as too short to be sure', () => {
    /** Builds a verdict with the given band and number of sections. */
    const verdict = (band: Verdict['band'], sections: number): Verdict => ({
      band,
      signals: [],
      captionKind: 'asr',
      wordCount: 350 * Math.max(sections, 1),
      modelVersion: 'test',
      analyzedAt: 0,
      chunks: buildChunkScores(
        text(350 * sections),
        Array.from({ length: sections }, (_, i) => ({ start: i * 350, end: (i + 1) * 350, probability: 0.2 })),
      ),
    });
    for (const band of ['few', 'some'] as const) {
      expect(isTooShortToBeSure(verdict(band, 1))).toBe(true);
      expect(displayBand(verdict(band, 1))).toBe('some');
    }
    expect(isTooShortToBeSure(verdict('few', 2))).toBe(false);
    expect(displayBand(verdict('many', 3))).toBe('many');
    expect(isTooShortToBeSure({ ...verdict('insufficient', 0), chunks: undefined })).toBe(false);
  });
});

describe('server chunking', () => {
  it('splits into ~350-word ranges and folds a short tail', () => {
    expect(chunkWordRanges(700)).toEqual([
      { start: 0, end: 350 },
      { start: 350, end: 700 },
    ]);
    expect(chunkWordRanges(750)).toEqual([
      { start: 0, end: 350 },
      { start: 350, end: 750 },
    ]);
    expect(chunkWordRanges(200)).toEqual([{ start: 0, end: 200 }]);
  });

  it('returns a mock whose chunks pass the extension validation', () => {
    const t = text(1200);
    const mock = mockChunkedResult(t);
    expect(sanitizeChunks(mock.chunks, 1200)).toHaveLength(mock.chunks!.length);
    expect(mockChunkedResult(t)).toEqual(mock);
  });
});
