import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AnalysisController } from '@/entrypoints/youtube.content/controller';
import { bandLabel, describeState, DISCLAIMER, failureReason, insufficientReason } from '@/utils/labels';
import type { BadgeState } from '@/utils/types';

interface BadgeProps {
  controller: AnalysisController;
}

/** Calls back whenever YouTube toggles the `dark` attribute it puts on <html>. */
function subscribeTheme(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['dark'] });
  return () => observer.disconnect();
}

/** Returns true while YouTube shows its dark theme. */
function isYouTubeDark(): boolean {
  return document.documentElement.hasAttribute('dark');
}

/** Four-point sparkle used as the launcher and panel icon. */
function SparkleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M10 2l2.1 6.4L18.5 10.5l-6.4 2.1L10 19l-2.1-6.4L1.5 10.5l6.4-2.1z" fill="currentColor" />
      <path d="M19 13l1 3 3 1-3 1-1 3-1-3-3-1 3-1z" fill="currentColor" opacity="0.75" />
    </svg>
  );
}

/** Renders the panel content for the current check state. */
function PanelBody({ state, controller }: { state: BadgeState; controller: AnalysisController }) {
  switch (state.phase) {
    case 'idle':
      return (
        <>
          <p>Estimate how many AI-style writing patterns this video's captions contain.</p>
          <button className="ais-primary" onClick={() => void controller.run()}>
            Check this video
          </button>
        </>
      );
    case 'consent':
      return (
        <>
          <p>
            Checking sends this video's ID and caption text to our server. Nothing else is sent, and transcripts are
            not stored.
          </p>
          <button className="ais-primary" onClick={() => void controller.acceptAndRun()}>
            Agree and check
          </button>
        </>
      );
    case 'loading':
      return (
        <div className="ais-loading">
          <span className="ais-spinner" />
          Reading the captions and checking…
        </div>
      );
    case 'result': {
      const { verdict } = state;
      return (
        <>
          <div className={`ais-verdict ais-band-${verdict.band}`}>
            <span className="ais-verdict-label">{bandLabel(verdict.band)}</span>
            {verdict.band !== 'insufficient' && <span className="ais-confidence">{verdict.confidence} confidence</span>}
          </div>
          {verdict.band === 'insufficient' ? (
            <p>{insufficientReason(verdict)}</p>
          ) : (
            <>
              <p className="ais-muted">{DISCLAIMER}</p>
              {verdict.signals.length > 0 ? (
                <>
                  <h3 className="ais-subhead">What stood out</h3>
                  <ul className="ais-signals">
                    {verdict.signals.map((signal, i) => (
                      <li key={i}>
                        <q>{signal.quote}</q>
                        <span>{signal.reason}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="ais-muted">No specific passages stood out.</p>
              )}
            </>
          )}
          <p className="ais-meta">
            {verdict.captionKind === 'asr' ? 'Auto-generated captions' : 'Uploaded captions'} · {verdict.wordCount}{' '}
            words
          </p>
        </>
      );
    }
    case 'unavailable':
      return (
        <>
          <p>{failureReason(state.reason)}</p>
          {state.reason !== 'none' && state.reason !== 'login' && (
            <button className="ais-secondary" onClick={() => void controller.run()}>
              Try again
            </button>
          )}
        </>
      );
    case 'quota':
      return <p>Check limit reached. Try again later.</p>;
    case 'error':
      return (
        <>
          <p>Couldn't check this video: {state.message}</p>
          <button className="ais-secondary" onClick={() => void controller.run()}>
            Try again
          </button>
        </>
      );
  }
}

/** Floating launcher pinned to the top-right edge that opens a panel and checks the current video. */
export default function Badge({ controller }: BadgeProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const dark = useSyncExternalStore(subscribeTheme, isYouTubeDark);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    /** Closes the panel when Escape is pressed. */
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  /** Opens the panel and starts a check when this video has not been checked yet. */
  const openAndCheck = () => {
    setOpen(true);
    if (state.phase === 'idle') void controller.run();
  };

  const band = state.phase === 'result' ? state.verdict.band : null;
  const label = state.phase === 'idle' ? 'Check this video for AI-style writing' : describeState(state);

  return (
    <div className={`ais-root${dark ? ' ais-dark' : ''}`}>
      {open ? (
        <section className="ais-panel" role="dialog" aria-label="AI Script Check">
          <header className="ais-header">
            <span className="ais-logo">
              <SparkleIcon size={16} />
            </span>
            <span className="ais-title">AI Script Check</span>
            <button className="ais-close" aria-label="Close" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>
          <div className="ais-body">
            <PanelBody state={state} controller={controller} />
          </div>
        </section>
      ) : (
        <button className="ais-launcher" aria-label={label} title={label} onClick={openAndCheck}>
          {state.phase === 'loading' ? <span className="ais-spinner" /> : <SparkleIcon />}
          {band && <span className={`ais-dot ais-band-${band}`} />}
        </button>
      )}
    </div>
  );
}
