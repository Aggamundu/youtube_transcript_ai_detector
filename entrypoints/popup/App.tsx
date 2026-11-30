import { useEffect, useState } from 'react';
import Logo from '@/components/Logo';
import { APP_NAME } from '@/utils/brand';
import type { PopupOpenedMessage } from '@/utils/messages';
import { getSettings, updateSettings } from '@/utils/settings';

/** Standard power symbol: an open circle with a vertical bar through the gap at the top. */
function PowerIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M7.05 6.05a8 8 0 1 0 9.9 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M12 3v8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Toolbar popup: the extension's logo and a power button that turns it on or off everywhere. */
function App() {
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    void getSettings().then((settings) => setEnabled(settings.enabled));
    // Counted by the background worker, which keeps running after the popup closes.
    void browser.runtime.sendMessage({ type: 'popupOpened' } satisfies PopupOpenedMessage).catch(() => {});
  }, []);

  /** Flips the master switch; open YouTube tabs pick up the change immediately. */
  const toggle = async () => {
    if (enabled === null) return;
    setEnabled((await updateSettings({ enabled: !enabled })).enabled);
  };

  const on = enabled === true;
  return (
    <main className={`popup${on ? ' is-on' : ''}`}>
      <div className="logo">
        <span className="logo-mark">
          <Logo size={32} />
        </span>
        <span className="logo-name">{APP_NAME}</span>
      </div>
      <button
        className="power"
        role="switch"
        aria-checked={on}
        aria-label={`${APP_NAME} is ${on ? 'on' : 'off'}`}
        disabled={enabled === null}
        onClick={() => void toggle()}
      >
        <PowerIcon />
      </button>
      <p className="state" aria-hidden="true">
        {enabled === null ? '' : on ? 'On' : 'Off'}
      </p>
    </main>
  );
}

export default App;
