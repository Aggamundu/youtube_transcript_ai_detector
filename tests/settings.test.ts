import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { getSettings, updateSettings, watchEnabled } from '../utils/settings';

describe('on/off setting', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('is on by default, including for installs saved before the switch existed', async () => {
    expect((await getSettings()).enabled).toBe(true);
    await fakeBrowser.storage.local.set({ settings: { installId: 'x', autoAnalyze: true, disclosureAccepted: true } });
    expect((await getSettings()).enabled).toBe(true);
  });

  it('tells open tabs when it is switched off and on, but not for other setting changes', async () => {
    await getSettings();
    const seen: boolean[] = [];
    const stop = watchEnabled((enabled) => seen.push(enabled));
    await updateSettings({ enabled: false });
    await fakeBrowser.storage.local.set({ unrelated: 1 });
    await updateSettings({ enabled: true });
    stop();
    await updateSettings({ enabled: false });
    expect(seen).toEqual([false, true]);
  });
});
