import { useEffect, useState } from 'react';
import { describeState } from '@/utils/labels';
import type { StatusRequest, StatusResponse } from '@/utils/messages';
import { getSettings, updateSettings, type Settings } from '@/utils/settings';

/** Asks the active tab's content script for its status, or null when it is not a YouTube video page. */
async function readStatus(): Promise<StatusResponse | null> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return null;
    const request: StatusRequest = { type: 'getStatus' };
    const status: StatusResponse | undefined = await browser.tabs.sendMessage(tab.id, request);
    return status?.videoId ? status : null;
  } catch {
    return null;
  }
}

/** Popup that shows the current video's status and holds the auto-check opt-in. */
function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<StatusResponse | null | undefined>(undefined);

  useEffect(() => {
    void getSettings().then(setSettings);
    void readStatus().then(setStatus);
  }, []);

  /** Turns automatic checking on or off, counting the visible disclosure as consent. */
  const toggleAuto = async (enabled: boolean) => {
    setSettings(await updateSettings(enabled ? { autoAnalyze: true, disclosureAccepted: true } : { autoAnalyze: false }));
  };

  return (
    <main className="popup">
      <h1>AI Script Check</h1>
      <p className="status">
        {status === undefined
          ? 'Loading…'
          : status
            ? describeState(status.state)
            : 'Open a YouTube video or Short to check its script.'}
      </p>
      <label className="toggle">
        <input
          type="checkbox"
          checked={settings?.autoAnalyze ?? false}
          disabled={!settings}
          onChange={(e) => void toggleAuto(e.target.checked)}
        />
        Check every video automatically
      </label>
      <p className="note">
        Checking sends the video ID and its caption text to our server for analysis, along with a random install ID used
        for usage limits. Transcripts are not stored. With automatic checking on, this includes every video you watch.
        Turn it off to check only when you click the launcher.
      </p>
      <p className="note">Results are estimates based on writing patterns, not proof of how a script was written.</p>
    </main>
  );
}

export default App;
