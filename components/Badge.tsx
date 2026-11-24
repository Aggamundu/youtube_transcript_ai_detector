import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Logo from '@/components/Logo';
import type { AnalysisController } from '@/entrypoints/youtube.content/controller';
import { APP_NAME } from '@/utils/brand';
import { CHUNK_BANDS, formatPercent, formatTime } from '@/utils/chunks';
import {
  bandLabel,
  chunkSummary,
  displayBand,
  failureReason,
  insufficientReason,
  isTooShortToBeSure,
  PAUSED_MESSAGE,
  quotaMessage,
  sectionLabel,
  TOO_SHORT_NOTE,
} from '@/utils/labels';
import { seekVideo } from '@/utils/player';
import { loadingPercent, loadingStepLabel } from '@/utils/progress';
import type { BadgeState, ChunkScore, LoadingStep, Verdict } from '@/utils/types';

interface BadgeProps {
  controller: AnalysisController;
  /** Jumps the video to a time in seconds; defaults to seeking YouTube's player. */
  onSeek?: (seconds: number) => void;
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

/** Horizontal meter for a probability, with tick marks at the band cut-offs. */
function ScoreMeter({ probability, band }: { probability: number; band: string }) {
  return (
    <div
      className="ais-meter"
      role="meter"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(probability * 100)}
      aria-label="AI-style score"
    >
      <span className={`ais-meter-fill ais-fill-${band}`} style={{ width: `${probability * 100}%` }} />
      <span className="ais-meter-tick" style={{ left: `${CHUNK_BANDS.many * 100}%` }} />
    </div>
  );
}

/** Verdict card at the top: likely AI or not, overall score, and how many sections scored high (or "too short"). */
function OverallSummary({ verdict }: { verdict: Verdict }) {
  const { band, probability, chunks } = verdict;
  const tone = displayBand(verdict);
  return (
    <div className={`ais-verdict ais-band-${tone}`}>
      <div className="ais-verdict-row">
        <span className="ais-verdict-label">{bandLabel(band)}</span>
        {probability !== undefined && band !== 'insufficient' && (
          <span className="ais-verdict-score" title="Overall AI-likelihood score">
            {formatPercent(probability)}
          </span>
        )}
      </div>
      {probability !== undefined && band !== 'insufficient' && <ScoreMeter probability={probability} band={tone} />}
      {isTooShortToBeSure(verdict) ? (
        <span className="ais-confidence ais-too-short">{TOO_SHORT_NOTE}</span>
      ) : (
        band !== 'insufficient' &&
        chunks &&
        chunks.length > 0 && <span className="ais-confidence">{chunkSummary(chunks)}</span>
      )}
    </div>
  );
}

/** Formats a section's time span such as "4:05–6:10", or just the start for the last section. */
function timeRange(chunk: ChunkScore): string {
  if (chunk.startTime === undefined) return '';
  return chunk.endTime !== undefined
    ? `${formatTime(chunk.startTime)}–${formatTime(chunk.endTime)}`
    : formatTime(chunk.startTime);
}

/** One strip segment per section, sized by its word count and coloured by its band; clicking jumps to that section. */
function ChunkStrip({ chunks, onPick }: { chunks: ChunkScore[]; onPick: (index: number) => void }) {
  const total = chunks.reduce((sum, c) => sum + (c.end - c.start), 0) || 1;
  return (
    <div className="ais-strip" role="list" aria-label="Score by section, start to end of the video">
      {chunks.map((chunk, i) => (
        <button
          key={chunk.start}
          role="listitem"
          className={`ais-strip-seg ais-fill-${chunk.band}`}
          style={{ flexGrow: (chunk.end - chunk.start) / total }}
          title={`Section ${i + 1}${chunk.startTime !== undefined ? ` (${timeRange(chunk)})` : ''}: ${formatPercent(
            chunk.probability,
          )}`}
          aria-label={`Section ${i + 1}, AI-style score ${formatPercent(chunk.probability)}`}
          onClick={() => onPick(i)}
        />
      ))}
    </div>
  );
}

/** Section-by-section breakdown with a sort toggle, expandable excerpts and timestamps that seek the video. */
function ChunkBreakdown({ chunks, onSeek }: { chunks: ChunkScore[]; onSeek: (seconds: number) => void }) {
  const [sortByScore, setSortByScore] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [scrollTarget, setScrollTarget] = useState<{ index: number } | null>(null);
  const itemRefs = useRef(new Map<number, HTMLLIElement>());

  const order = chunks.map((_, i) => i);
  if (sortByScore) order.sort((a, b) => chunks[b]!.probability - chunks[a]!.probability);

  // Scroll only after the picked section has expanded, so its full height is measured.
  useEffect(() => {
    if (scrollTarget) itemRefs.current.get(scrollTarget.index)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [scrollTarget]);

  /** Expands a section and asks for it to be scrolled into view (used by the strip). */
  const pick = (index: number) => {
    setExpanded(index);
    setScrollTarget({ index });
  };

  return (
    <section className="ais-breakdown">
      <div className="ais-breakdown-sticky">
        <div className="ais-breakdown-head">
          <h3 className="ais-subhead">Section breakdown</h3>
          <div className="ais-segmented" role="group" aria-label="Sort sections">
            <button aria-pressed={!sortByScore} onClick={() => setSortByScore(false)}>
              In order
            </button>
            <button aria-pressed={sortByScore} onClick={() => setSortByScore(true)}>
              Highest
            </button>
          </div>
        </div>
        <ChunkStrip chunks={chunks} onPick={pick} />
        <div className="ais-strip-legend">
          <span>{chunks[0]?.startTime !== undefined ? formatTime(chunks[0].startTime) : 'Start'}</span>
          <span>End</span>
        </div>
      </div>
      <ol className="ais-chunks">
        {order.map((i) => {
          const chunk = chunks[i]!;
          const open = expanded === i;
          return (
            <li
              key={chunk.start}
              ref={(el) => {
                if (el) itemRefs.current.set(i, el);
                else itemRefs.current.delete(i);
              }}
              className={`ais-chunk${open ? ' ais-open' : ''}`}
            >
              <div className="ais-chunk-row">
                {chunk.startTime !== undefined && (
                  <button
                    className="ais-time"
                    title={`Play from ${formatTime(chunk.startTime)}`}
                    aria-label={`Play section ${i + 1} from ${formatTime(chunk.startTime)}`}
                    onClick={() => onSeek(chunk.startTime!)}
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                      <path d="M2 1l7 4-7 4z" fill="currentColor" />
                    </svg>
                    {timeRange(chunk)}
                  </button>
                )}
                <button className="ais-chunk-head" aria-expanded={open} onClick={() => setExpanded(open ? null : i)}>
                  <span className="ais-chunk-title">
                    Section {i + 1}
                    <span className={`ais-chunk-tag ais-text-${chunk.band}`}>{sectionLabel(chunk.band)}</span>
                  </span>
                  <span className={`ais-chunk-score ais-text-${chunk.band}`}>{formatPercent(chunk.probability)}</span>
                </button>
              </div>
              <ScoreMeter probability={chunk.probability} band={chunk.band} />
              <p className="ais-chunk-text">
                {chunk.excerpt}
                {chunk.truncated && '…'}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Full result view: overall evaluation, then the section breakdown and the footer. */
function ResultView({ verdict, onSeek }: { verdict: Verdict; onSeek: (seconds: number) => void }) {
  if (verdict.band === 'insufficient') {
    return (
      <>
        <OverallSummary verdict={verdict} />
        <p>{insufficientReason(verdict)}</p>
        <ResultMeta verdict={verdict} />
      </>
    );
  }
  return (
    <>
      <OverallSummary verdict={verdict} />
      {verdict.chunks && verdict.chunks.length > 0 && <ChunkBreakdown chunks={verdict.chunks} onSeek={onSeek} />}
      <ResultMeta verdict={verdict} />
    </>
  );
}

/** Footer with the caption type, word count and number of sections. */
function ResultMeta({ verdict }: { verdict: Verdict }) {
  const sections = verdict.chunks?.length ?? 0;
  return (
    <footer className="ais-meta">
      <p>
        {verdict.captionKind === 'asr' ? 'Auto-generated captions' : 'Uploaded captions'} · {verdict.wordCount} words
        {verdict.chunks ? ` · ${sections} ${sections === 1 ? 'section' : 'sections'}` : ''}
      </p>
    </footer>
  );
}

/** Returns the running step's label and estimated percent, re-rendering a few times a second while a check runs. */
function useLoadingProgress(state: BadgeState): { label: string; percent: number } | null {
  const checking = state.phase === 'idle' || state.phase === 'loading';
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => setNow(Date.now()), 150);
    return () => clearInterval(timer);
  }, [checking]);
  if (!checking) return null;
  const step: LoadingStep = (state.phase === 'loading' && state.step) || 'captions';
  const since = (state.phase === 'loading' && state.since) || now;
  const sections = state.phase === 'loading' ? state.sections : undefined;
  const elapsed = now - since;
  return { label: loadingStepLabel(step, sections, elapsed), percent: loadingPercent(step, elapsed, sections) };
}

/** Thin progress bar for a running check; the width eases between steps through a CSS transition. */
function ProgressBar({ percent, label, done = false }: { percent: number; label: string; done?: boolean }) {
  return (
    <div
      className={`ais-progress${done ? ' ais-progress-done' : ''}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
    >
      <div className="ais-progress-fill" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** Renders the card body for the current check state. */
function PanelBody({
  state,
  controller,
  onSeek,
}: {
  state: BadgeState;
  controller: AnalysisController;
  onSeek: (seconds: number) => void;
}) {
  switch (state.phase) {
    // While checking, the card shows only its header's percent and progress bar.
    case 'idle':
    case 'loading':
      return null;
    case 'result':
      return <ResultView verdict={state.verdict} onSeek={onSeek} />;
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
      return <p>{quotaMessage()}</p>;
    case 'paused':
      return (
        <>
          <p>{PAUSED_MESSAGE}</p>
          <button className="ais-secondary" onClick={() => void controller.run()}>
            Try again
          </button>
        </>
      );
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

// How long the finished bar stays: its fill to 100% (0.25s) plus its fade (0.25s after a 0.2s delay), in style.css.
const FINISH_MS = 500;

// Remembered across videos and remounts for this tab, so collapsing the card sticks while browsing.
let inlineCollapsed = false;

/** Short status shown in the inline card's header, so the result is visible even when collapsed. */
function HeaderStatus({ state, percent }: { state: BadgeState; percent?: number }) {
  if (state.phase === 'loading' || state.phase === 'idle') {
    return <span className="ais-progress-pct ais-header-pct">{percent ?? 0}%</span>;
  }
  if (state.phase !== 'result') return null;
  const { band, probability } = state.verdict;
  return (
    <span className={`ais-pill ais-band-${displayBand(state.verdict)}`} title={bandLabel(band)}>
      {band === 'insufficient' ? bandLabel(band) : sectionLabel(band)}
      {probability !== undefined && band !== 'insufficient' ? ` · ${formatPercent(probability)}` : ''}
    </span>
  );
}

/** Card embedded in YouTube's sidebar next to the video, always showing the current check; it can be collapsed. */
function InlineCard({
  state,
  controller,
  onSeek,
}: {
  state: BadgeState;
  controller: AnalysisController;
  onSeek: (seconds: number) => void;
}) {
  const [collapsed, setCollapsed] = useState(inlineCollapsed);

  /** Collapses or expands the card and remembers the choice for the next video. */
  const toggle = () => {
    inlineCollapsed = !collapsed;
    setCollapsed(inlineCollapsed);
  };

  // While a check runs, only the header's percent and the bar under it show; the body appears once there is a result.
  const progress = useLoadingProgress(state);
  const checking = progress !== null;
  const showBody = !collapsed && !checking;

  // When a check ends, the body shows at once while the bar briefly fills to 100% and fades, instead of vanishing.
  // Set during render (not in an effect) so the bar never drops out for a frame between the last percent and 100%.
  const [finishing, setFinishing] = useState(false);
  const [wasChecking, setWasChecking] = useState(checking);
  if (wasChecking !== checking) {
    setWasChecking(checking);
    setFinishing(!checking);
  }
  useEffect(() => {
    if (!finishing) return;
    const timer = setTimeout(() => setFinishing(false), FINISH_MS);
    return () => clearTimeout(timer);
  }, [finishing]);

  return (
    <section className={`ais-card${showBody ? '' : ' ais-collapsed'}`} aria-label={APP_NAME} aria-busy={checking}>
      <header className="ais-header">
        <span className="ais-logo">
          <Logo size={22} />
        </span>
        <span className="ais-title">{APP_NAME}</span>
        <HeaderStatus state={state} percent={progress?.percent} />
        <button
          className="ais-close ais-chevron"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Show details' : 'Hide details'}
          onClick={toggle}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
        {/* One element throughout, so the fill animates from its last percent to 100% when the check ends. */}
        {(progress || finishing) && (
          <ProgressBar
            percent={progress?.percent ?? 100}
            label={progress ? progress.label : 'Check finished'}
            done={!progress}
          />
        )}
      </header>
      {progress && (
        <p className="ais-progress-status" aria-live="polite">
          {progress.label}
        </p>
      )}
      {showBody && (
        <div className="ais-body">
          <PanelBody state={state} controller={controller} onSeek={onSeek} />
        </div>
      )}
    </section>
  );
}

/** Shows the check for the current video as a card in the watch page's sidebar. */
export default function Badge({ controller, onSeek = seekVideo }: BadgeProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const dark = useSyncExternalStore(subscribeTheme, isYouTubeDark);
  return (
    <div className={`ais-root ais-inline${dark ? ' ais-dark' : ''}`}>
      <InlineCard state={state} controller={controller} onSeek={onSeek} />
    </div>
  );
}
