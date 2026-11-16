import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { getCachedVerdict, MAX_ENTRIES, setCachedVerdict, VERDICT_TTL_MS } from '../utils/cache';
import type { Verdict } from '../utils/types';

const verdict: Verdict = {
  band: 'some',
  confidence: 'low',
  signals: [],
  captionKind: 'manual',
  wordCount: 400,
  modelVersion: 'test',
  analyzedAt: 0,
};

describe('verdict cache', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('returns a stored verdict until it expires', async () => {
    await setCachedVerdict('aaaaaaaaaaa', verdict, 1000);
    expect(await getCachedVerdict('aaaaaaaaaaa', 2000)).toEqual(verdict);
    expect(await getCachedVerdict('aaaaaaaaaaa', 1000 + VERDICT_TTL_MS + 1)).toBeNull();
  });

  it('evicts the oldest entries past the cap', async () => {
    for (let i = 0; i < MAX_ENTRIES + 2; i++) {
      await setCachedVerdict(`v${String(i).padStart(10, '0')}`, verdict, 1000);
    }
    expect(await getCachedVerdict('v0000000000', 2000)).toBeNull();
    expect(await getCachedVerdict(`v${String(MAX_ENTRIES + 1).padStart(10, '0')}`, 2000)).not.toBeNull();
  });
});
