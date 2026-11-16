import { describe, expect, it } from 'vitest';
import { parseJson3, pickCaptionTrack, toJson3Url } from '../utils/captions';
import {
  capConfidence,
  cleanTranscript,
  gateTranscript,
  LOW_CONFIDENCE_MAX_WORDS,
  MIN_WORDS,
} from '../utils/transcript-gate';
import { getVideoIdFromUrl } from '../utils/video-id';

const words = (n: number) => Array(n).fill('word').join(' ');

describe('getVideoIdFromUrl', () => {
  it('reads watch and shorts URLs', () => {
    expect(getVideoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(getVideoIdFromUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share')).toBe('dQw4w9WgXcQ');
  });

  it('returns null for other pages and bad IDs', () => {
    expect(getVideoIdFromUrl('https://www.youtube.com/')).toBeNull();
    expect(getVideoIdFromUrl('https://www.youtube.com/watch?v=short')).toBeNull();
    expect(getVideoIdFromUrl('not a url')).toBeNull();
  });
});

describe('transcript gate', () => {
  it('strips caption artifacts', () => {
    expect(cleanTranscript('[Music] hello  ♪ world [Applause]')).toBe('hello world');
  });

  it('rejects other languages and short transcripts', () => {
    expect(gateTranscript(words(500), 'es', 'manual')).toMatchObject({ ok: false, reason: 'language' });
    expect(gateTranscript(words(MIN_WORDS - 1), 'en', 'manual')).toMatchObject({ ok: false, reason: 'too-short' });
  });

  it('caps confidence by length and caption kind', () => {
    expect(gateTranscript(words(LOW_CONFIDENCE_MAX_WORDS - 1), 'en', 'manual')).toMatchObject({ confidenceCap: 'low' });
    expect(gateTranscript(words(1000), 'en-US', 'asr')).toMatchObject({ confidenceCap: 'medium' });
    expect(gateTranscript(words(1000), 'en', 'manual')).toMatchObject({ confidenceCap: 'high' });
    expect(capConfidence('high', 'medium')).toBe('medium');
    expect(capConfidence('low', 'high')).toBe('low');
  });
});

describe('captions', () => {
  it('prefers English manual, then English ASR', () => {
    const asr = { baseUrl: 'a', languageCode: 'en', kind: 'asr' };
    const manual = { baseUrl: 'm', languageCode: 'en' };
    const french = { baseUrl: 'f', languageCode: 'fr' };
    expect(pickCaptionTrack([french, asr, manual])).toBe(manual);
    expect(pickCaptionTrack([french, asr])).toBe(asr);
    expect(pickCaptionTrack([])).toBeNull();
  });

  it('joins json3 segments', () => {
    const data = { events: [{ segs: [{ utf8: 'Hello ' }, { utf8: 'there\n' }] }, {}, { segs: [{ utf8: 'friend' }] }] };
    expect(parseJson3(data)).toBe('Hello there friend');
    expect(parseJson3(null)).toBe('');
  });

  it('forces the json3 format', () => {
    expect(toJson3Url('/api/timedtext?v=x&fmt=srv3', 'https://www.youtube.com')).toContain('fmt=json3');
  });
});
