import { browser } from 'wxt/browser';

export interface Settings {
  /** Master on/off switch from the toolbar popup's power button; when off, no video is checked or shown. */
  enabled: boolean;
  /** Random per-install ID used only for quota accounting. */
  installId: string;
}

const KEY = 'settings';

/** Reads settings, creating the install ID on first use. */
export async function getSettings(): Promise<Settings> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  // Every video is checked automatically while the extension is switched on (the default).
  if (stored?.installId) {
    return { enabled: true, ...stored } as Settings;
  }
  const created: Settings = {
    enabled: true,
    ...stored,
    installId: crypto.randomUUID(),
  };
  await browser.storage.local.set({ [KEY]: created });
  return created;
}

/** Calls back with the new on/off state whenever it changes in any tab or the popup; returns an unsubscribe function. */
export function watchEnabled(onChange: (enabled: boolean) => void): () => void {
  /** Forwards changes to the stored settings' enabled flag. */
  const listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => {
    if (area !== 'local' || !changes[KEY]) return;
    const before = (changes[KEY].oldValue as Partial<Settings> | undefined)?.enabled ?? true;
    const after = (changes[KEY].newValue as Partial<Settings> | undefined)?.enabled ?? true;
    if (before !== after) onChange(after);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** Merges a partial update into the stored settings and returns the result. */
export async function updateSettings(patch: Partial<Omit<Settings, 'installId'>>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await browser.storage.local.set({ [KEY]: next });
  return next;
}
