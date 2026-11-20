import { browser } from 'wxt/browser';

export interface Settings {
  autoAnalyze: boolean;
  /** True once the user has seen that transcripts are sent to our server. */
  disclosureAccepted: boolean;
  /** Random per-install ID used only for quota accounting. */
  installId: string;
}

const KEY = 'settings';

/** Reads settings, creating the install ID on first use. */
export async function getSettings(): Promise<Settings> {
  const stored = (await browser.storage.local.get(KEY))[KEY] as Partial<Settings> | undefined;
  // Every video is checked automatically by default; checks still wait until the disclosure is accepted once.
  if (stored?.installId) {
    return { autoAnalyze: true, disclosureAccepted: false, ...stored } as Settings;
  }
  const created: Settings = {
    autoAnalyze: true,
    disclosureAccepted: false,
    ...stored,
    installId: crypto.randomUUID(),
  };
  await browser.storage.local.set({ [KEY]: created });
  return created;
}

/** Merges a partial update into the stored settings and returns the result. */
export async function updateSettings(patch: Partial<Omit<Settings, 'installId'>>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await browser.storage.local.set({ [KEY]: next });
  return next;
}
