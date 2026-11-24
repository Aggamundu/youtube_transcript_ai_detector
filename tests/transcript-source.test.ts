import { describe, expect, it, vi } from 'vitest';
import { type CaptionText, EMPTY_CAPTIONS, fetchCaptionText, parseCaptionRequest } from '../utils/captions';
import { getTranscript, type PlayerResponse, type TranscriptEnv } from '../utils/transcript-source';

const VIDEO = 'dQw4w9WgXcQ';
const ORIGIN = 'https://www.youtube.com';
const PAGE_TEXT = 'hello there this is the transcript text';
const CAPTIONS: CaptionText = { text: PAGE_TEXT, cues: [[0, 0]] };

// A trimmed copy of the json3 shape YouTube returns: events with segments, plus a segment-less timing event.
const JSON3 = JSON.stringify({
  wireMagic: 'pb3',
  events: [
    { tStartMs: 0, dDurationMs: 1000, segs: [{ utf8: 'hello ' }, { utf8: 'there' }] },
    { tStartMs: 1000, dDurationMs: 500 },
    { tStartMs: 1500, dDurationMs: 2000, segs: [{ utf8: 'this is the\ntranscript' }, { utf8: ' text' }] },
  ],
});

/** Builds a player response with the given caption tracks. */
function playerWith(tracks: { baseUrl: string; languageCode: string; kind?: string }[]): PlayerResponse {
  return { captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } } };
}

/** Builds a fake page environment where every fallback returns nothing unless overridden. */
function makeEnv(overrides: Partial<TranscriptEnv> = {}): TranscriptEnv {
  return {
    // The fake never really waits: it reads once, which is enough to model "found" and "timed out".
    waitFor: async (read) => read() ?? null,
    getPlayerResponse: () => playerWith([{ baseUrl: '/api/timedtext?v=x', languageCode: 'en', kind: 'asr' }]),
    fetchCaptionText: async () => EMPTY_CAPTIONS,
    getCapturedUrl: () => undefined,
    refreshCaptured: () => {},
    triggerCaptionLoad: () => {},
    readTranscriptFromDom: async () => EMPTY_CAPTIONS,
    debug: () => {},
    ...overrides,
  };
}

describe('fetchCaptionText', () => {
  it('parses a json3 caption response into text and cue start times', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON3)) as unknown as typeof fetch;
    expect(await fetchCaptionText('/api/timedtext?v=x', ORIGIN, fetchFn)).toEqual({
      text: PAGE_TEXT,
      // "hello there" starts at 0s; "this is the transcript text" starts at character 12 and 1.5s.
      cues: [
        [0, 0],
        [12, 1.5],
      ],
    });
    expect(String(vi.mocked(fetchFn).mock.calls[0]?.[0])).toContain('fmt=json3');
  });

  it('returns empty captions for the empty 200 YouTube sends without a token', async () => {
    const fetchFn = (async () => new Response('')) as typeof fetch;
    expect(await fetchCaptionText('/api/timedtext?v=x', ORIGIN, fetchFn)).toEqual(EMPTY_CAPTIONS);
  });

  it('returns empty captions for HTTP errors, invalid JSON and network failures', async () => {
    expect(
      await fetchCaptionText('/x', ORIGIN, (async () => new Response('no', { status: 403 })) as typeof fetch),
    ).toEqual(EMPTY_CAPTIONS);
    expect(await fetchCaptionText('/x', ORIGIN, (async () => new Response('<html>')) as typeof fetch)).toEqual(
      EMPTY_CAPTIONS,
    );
    expect(
      await fetchCaptionText('/x', ORIGIN, (async () => {
        throw new TypeError('Failed to fetch');
      }) as typeof fetch),
    ).toEqual(EMPTY_CAPTIONS);
  });
});

describe('parseCaptionRequest', () => {
  it('accepts signed caption requests', () => {
    const url = `${ORIGIN}/api/timedtext?v=${VIDEO}&lang=en&pot=abc&fmt=srv3`;
    expect(parseCaptionRequest(url, ORIGIN)).toEqual({ videoId: VIDEO, url });
  });

  it('accepts relative URLs', () => {
    expect(parseCaptionRequest(`/api/timedtext?v=${VIDEO}&pot=abc`, ORIGIN)?.videoId).toBe(VIDEO);
  });

  it('ignores unsigned, unrelated and malformed requests', () => {
    expect(parseCaptionRequest(`${ORIGIN}/api/timedtext?v=${VIDEO}`, ORIGIN)).toBeNull();
    expect(parseCaptionRequest(`${ORIGIN}/watch?v=${VIDEO}&pot=abc`, ORIGIN)).toBeNull();
    expect(parseCaptionRequest(`${ORIGIN}/api/timedtext?pot=abc`, ORIGIN)).toBeNull();
    expect(parseCaptionRequest('http://[bad/api/timedtext?v=x&pot=1', ORIGIN)).toBeNull();
  });
});

describe('getTranscript fallback chain', () => {
  it('uses the track URL when it returns captions', async () => {
    const result = await getTranscript(VIDEO, makeEnv({ fetchCaptionText: async () => CAPTIONS }));
    expect(result).toEqual({
      ok: true,
      transcript: { videoId: VIDEO, text: PAGE_TEXT, kind: 'asr', lang: 'en', cues: CAPTIONS.cues },
    });
  });

  it('labels uploaded captions as manual', async () => {
    const env = makeEnv({
      getPlayerResponse: () => playerWith([{ baseUrl: '/t', languageCode: 'en' }]),
      fetchCaptionText: async () => CAPTIONS,
    });
    const result = await getTranscript(VIDEO, env);
    expect(result.ok && result.transcript.kind).toBe('manual');
  });

  it('prefers English uploaded captions over auto-generated ones', async () => {
    const fetchCaptionText = vi.fn(async () => CAPTIONS);
    const env = makeEnv({
      getPlayerResponse: () =>
        playerWith([
          { baseUrl: '/asr', languageCode: 'en', kind: 'asr' },
          { baseUrl: '/manual', languageCode: 'en' },
        ]),
      fetchCaptionText,
    });
    await getTranscript(VIDEO, env);
    expect(fetchCaptionText).toHaveBeenCalledWith('/manual');
  });

  it('falls back to the player\'s signed request when the track URL is empty (the real failure seen on YouTube)', async () => {
    const signed = `${ORIGIN}/api/timedtext?v=${VIDEO}&pot=abc`;
    const fetchCaptionText = vi.fn(async (url: string) => (url === signed ? CAPTIONS : EMPTY_CAPTIONS));
    const triggerCaptionLoad = vi.fn();
    const result = await getTranscript(
      VIDEO,
      makeEnv({ fetchCaptionText, getCapturedUrl: () => signed, triggerCaptionLoad }),
    );
    expect(result.ok && result.transcript.text).toBe(PAGE_TEXT);
    expect(fetchCaptionText).toHaveBeenLastCalledWith(signed);
    // The request was already captured, so the player must not be poked.
    expect(triggerCaptionLoad).not.toHaveBeenCalled();
  });

  it('asks the player to load captions, then uses the request it makes', async () => {
    const signed = `${ORIGIN}/api/timedtext?v=${VIDEO}&pot=abc`;
    let loaded = false;
    const env = makeEnv({
      fetchCaptionText: async (url) => (url === signed ? CAPTIONS : EMPTY_CAPTIONS),
      getCapturedUrl: () => (loaded ? signed : undefined),
      triggerCaptionLoad: () => {
        loaded = true;
      },
      // Models a request that appears while waiting.
      waitFor: async (read) => {
        loaded = true;
        return read() ?? null;
      },
    });
    const result = await getTranscript(VIDEO, env);
    expect(result.ok && result.transcript.text).toBe(PAGE_TEXT);
  });

  it('falls back to the transcript panel when the caption fetches are empty', async () => {
    const result = await getTranscript(VIDEO, makeEnv({ readTranscriptFromDom: async () => CAPTIONS }));
    expect(result.ok && result.transcript).toMatchObject({ text: PAGE_TEXT, lang: 'en', kind: 'asr' });
  });

  it('tries the transcript panel before the slow wait for the player to load captions', async () => {
    const triggerCaptionLoad = vi.fn();
    const result = await getTranscript(
      VIDEO,
      makeEnv({ readTranscriptFromDom: async () => CAPTIONS, triggerCaptionLoad }),
    );
    expect(result.ok).toBe(true);
    expect(triggerCaptionLoad).not.toHaveBeenCalled();
  });

  it('only pokes the player after the panel comes back empty', async () => {
    const calls: string[] = [];
    const env = makeEnv({
      readTranscriptFromDom: async () => {
        calls.push('panel');
        return EMPTY_CAPTIONS;
      },
      triggerCaptionLoad: () => calls.push('trigger'),
    });
    expect(await getTranscript(VIDEO, env)).toEqual({ ok: false, reason: 'gated' });
    expect(calls).toEqual(['panel', 'trigger']);
  });

  it('reports gated when every fallback is empty', async () => {
    expect(await getTranscript(VIDEO, makeEnv())).toEqual({ ok: false, reason: 'gated' });
  });

  it('reports none when the video has no caption tracks', async () => {
    expect(await getTranscript(VIDEO, makeEnv({ getPlayerResponse: () => playerWith([]) }))).toEqual({
      ok: false,
      reason: 'none',
    });
  });

  it('reports login when YouTube requires sign-in', async () => {
    const env = makeEnv({ getPlayerResponse: () => ({ playabilityStatus: { status: 'LOGIN_REQUIRED' } }) });
    expect(await getTranscript(VIDEO, env)).toEqual({ ok: false, reason: 'login' });
  });

  it('reports pending when the player response never arrives', async () => {
    expect(await getTranscript(VIDEO, makeEnv({ getPlayerResponse: () => null }))).toEqual({
      ok: false,
      reason: 'pending',
    });
  });
});
