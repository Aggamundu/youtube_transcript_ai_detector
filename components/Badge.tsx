import { useState, useSyncExternalStore } from 'react';
import type { AnalysisController } from '@/entrypoints/youtube.content/controller';
import { bandLabel, DISCLAIMER, failureReason, insufficientReason } from '@/utils/labels';

interface BadgeProps {
  controller: AnalysisController;
  variant: 'watch' | 'shorts';
}

/** Badge that shows the AI-script check for one video and lets the user start it. */
export default function Badge({ controller, variant }: BadgeProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const [open, setOpen] = useState(false);

  let body;
  switch (state.phase) {
    case 'idle':
      body = (
        <button className="ais-button" onClick={() => void controller.run()}>
          Check script for AI
        </button>
      );
      break;
    case 'consent':
      body = (
        <div className="ais-detail">
          <p>Checking sends this video's ID and caption text to our server. Nothing else is sent, and transcripts are not stored.</p>
          <button className="ais-button" onClick={() => void controller.acceptAndRun()}>
            Agree and check
          </button>
        </div>
      );
      break;
    case 'loading':
      body = <span className="ais-pill">Checking…</span>;
      break;
    case 'result': {
      const { verdict } = state;
      body = (
        <>
          <button className={`ais-pill ais-${verdict.band}`} onClick={() => setOpen(!open)} aria-expanded={open}>
            {bandLabel(verdict.band)}
            {verdict.band !== 'insufficient' && ` · ${verdict.confidence} confidence`}
          </button>
          {open && (
            <div className="ais-detail">
              {verdict.band === 'insufficient' ? (
                <p>{insufficientReason(verdict)}</p>
              ) : (
                <>
                  <p>{DISCLAIMER}</p>
                  <ul>
                    {verdict.signals.map((signal, i) => (
                      <li key={i}>
                        “{signal.quote}” — {signal.reason}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <p className="ais-meta">
                {verdict.captionKind === 'asr' ? 'Auto-generated captions' : 'Uploaded captions'} · {verdict.wordCount} words
              </p>
            </div>
          )}
        </>
      );
      break;
    }
    case 'unavailable':
      body = <span className="ais-pill">{failureReason(state.reason)}</span>;
      break;
    case 'quota':
      body = <span className="ais-pill">Check limit reached. Try again later.</span>;
      break;
    case 'error':
      body = (
        <button className="ais-pill" onClick={() => void controller.run()} title={state.message}>
          Couldn't check ({state.message}). Retry
        </button>
      );
      break;
  }

  return <div className={`ais-root ais-${variant}`}>{body}</div>;
}
