import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestAnalysis } from '../utils/api';
import { describeState, PAUSED_MESSAGE, quotaMessage, quotaResetTime, SECTION_NOTE } from '../utils/labels';

const request = { videoId: 'aaaaaaaaaaa', text: 'x', captionKind: 'asr' as const, lang: 'en', installId: 'id' };

/** Makes fetch return an empty JSON response with the given HTTP status. */
function stubStatus(status: number) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status })));
}

describe('limit and pause messages', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tells a daily limit (429) apart from a server-side pause (503)', async () => {
    stubStatus(429);
    expect(await requestAnalysis(request)).toEqual({ status: 'quota' });
    stubStatus(503);
    expect(await requestAnalysis(request)).toEqual({ status: 'paused' });
  });

  it('gives the reset time as the next midnight UTC in local time', () => {
    const now = new Date(Date.UTC(2026, 10, 20, 15, 30));
    const expected = new Date(Date.UTC(2026, 10, 21, 0, 0)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect(quotaResetTime(now)).toBe(expected);
    expect(quotaMessage(now)).toBe(`Daily check limit reached. It resets at ${expected}.`);
  });

  it('says the overall verdict is more reliable than one section', () => {
    expect(SECTION_NOTE).toMatch(/overall verdict.*more reliable than any single section/);
  });

  it('shows the pause message in the popup summary', () => {
    expect(describeState({ phase: 'paused' })).toBe(PAUSED_MESSAGE);
    expect(describeState({ phase: 'quota' })).toMatch(/^Daily check limit reached\. It resets at /);
  });
});
