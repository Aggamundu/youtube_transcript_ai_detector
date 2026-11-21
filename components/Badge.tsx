import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { AnalysisController } from '@/entrypoints/youtube.content/controller';
import { CHUNK_BANDS, formatPercent, formatTime } from '@/utils/chunks';
import {
  bandBreakdown,
  bandLabel,
  chunkSummary,
  describeState,
  DISCLAIMER,
  failureReason,
  insufficientReason,
  PAUSED_MESSAGE,
  quotaMessage,
  SECTION_NOTE,
  sectionLabel,
} from '@/utils/labels';
import { seekVideo } from '@/utils/player';
import type { BadgeState, ChunkScore, Verdict } from '@/utils/types';

interface BadgeProps {
  controller: AnalysisController;
  /** Jumps the video to a time in seconds; defaults to seeking YouTube's player. */
  onSeek?: (seconds: number) => void;
  /** "inline" renders a card in the page's sidebar; "floating" renders the edge launcher and its panel. */
  variant?: 'inline' | 'floating';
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

/** Stacked bar and legend showing how much of the transcript falls in each verdict band. */
function VerdictBreakdown({ chunks }: { chunks: ChunkScore[] }) {
  const shares = bandBreakdown(chunks);
  return (
    <div className="ais-vb">
      <div className="ais-vb-bar" aria-hidden="true">
        {shares.map(
          (s) => s.share > 0 && <span key={s.band} className={`ais-fill-${s.band}`} style={{ flexGrow: s.share }} />,
        )}
      </div>
      <ul className="ais-vb-legend">
        {shares.map((s) => (
          <li key={s.band}>
            <span className={`ais-vb-dot ais-fill-${s.band}`} />
            <span className="ais-vb-name">{sectionLabel(s.band)}</span>
            <span className="ais-vb-count">
              {s.sections} {s.sections === 1 ? 'section' : 'sections'} · {formatPercent(s.share)} of speech
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Verdict card at the top: likely AI or not, overall score, confidence, and the per-band breakdown. */
function OverallSummary({ verdict }: { verdict: Verdict }) {
  const { band, probability, chunks } = verdict;
  return (
    <div className={`ais-verdict ais-band-${band}`}>
      <span className="ais-kicker">Verdict</span>
      <div className="ais-verdict-row">
        <span className="ais-verdict-label">{bandLabel(band)}</span>
        {probability !== undefined && band !== 'insufficient' && (
          <span className="ais-verdict-score" title="Overall AI-likelihood score">
            {formatPercent(probability)}
          </span>
        )}
      </div>
      {probability !== undefined && band !== 'insufficient' && <ScoreMeter probability={probability} band={band} />}
      {band !== 'insufficient' && (
        <span className="ais-confidence">
          {verdict.confidence} confidence{chunks && chunks.length > 0 ? ` · ${chunkSummary(chunks)}` : ''}
        </span>
      )}
      {band !== 'insufficient' && chunks && chunks.length > 0 && <VerdictBreakdown chunks={chunks} />}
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

/** One strip segment per section, sized by its word count and coloured by its score; clicking jumps to that section. */
function ChunkStrip({ chunks, onPick }: { chunks: ChunkScore[]; onPick: (index: number) => void }) {
  const total = chunks.reduce((sum, c) => sum + (c.end - c.start), 0) || 1;
  return (
    <div className="ais-strip" role="list" aria-label="Score by section, start to end of the video">
      {chunks.map((chunk, i) => (
        <button
          key={chunk.start}
          role="listitem"
          className={`ais-strip-seg ais-fill-${chunk.band}`}
          style={{ flexGrow: (chunk.end - chunk.start) / total, opacity: 0.35 + chunk.probability * 0.65 }}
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
        {chunks.length > 1 && <p className="ais-muted ais-section-note">{SECTION_NOTE}</p>}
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

/** Full result view: overall evaluation, then the section breakdown and any quoted signals. */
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
      <p className="ais-muted">{DISCLAIMER}</p>
      {verdict.chunks && verdict.chunks.length > 0 && <ChunkBreakdown chunks={verdict.chunks} onSeek={onSeek} />}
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
        !verdict.chunks && <p className="ais-muted">No specific passages stood out.</p>
      )}
      <ResultMeta verdict={verdict} />
    </>
  );
}

/** Footer line with the caption type and word count. */
function ResultMeta({ verdict }: { verdict: Verdict }) {
  return (
    <p className="ais-meta">
      {verdict.captionKind === 'asr' ? 'Auto-generated captions' : 'Uploaded captions'} · {verdict.wordCount} words
      {verdict.chunks ? ` · ${verdict.chunks.length} sections` : ''}
    </p>
  );
}

/** Renders the panel content for the current check state. */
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
            AI Script Check looks at every video you open. Each check sends the video's ID and caption text to our
            server. Nothing else is sent, and transcripts are not stored.
          </p>
          <p className="ais-muted">You can turn automatic checks off in the extension's popup.</p>
          <button className="ais-primary" onClick={() => void controller.acceptAndRun()}>
            Agree and start checking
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

// Remembered across videos and remounts for this tab, so collapsing the card sticks while browsing.
let inlineCollapsed = false;

/** Short status shown in the inline card's header, so the result is visible even when collapsed. */
function HeaderStatus({ state }: { state: BadgeState }) {
  if (state.phase === 'loading') return <span className="ais-spinner ais-spinner-sm" aria-label="Checking" />;
  if (state.phase !== 'result') return null;
  const { band, probability } = state.verdict;
  return (
    <span className={`ais-pill ais-band-${band}`} title={bandLabel(band)}>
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

  return (
    <section className={`ais-card${collapsed ? ' ais-collapsed' : ''}`} aria-label="AI Script Check">
      <header className="ais-header">
        <span className="ais-logo">
          <SparkleIcon size={16} />
        </span>
        <span className="ais-title">AI Script Check</span>
        <HeaderStatus state={state} />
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
      </header>
      {!collapsed && (
        <div className="ais-body">
          <PanelBody state={state} controller={controller} onSeek={onSeek} />
        </div>
      )}
    </section>
  );
}

/** Shows the check for the current video: inline in the page's sidebar, or as a floating launcher where there is none. */
export default function Badge({ controller, onSeek = seekVideo, variant = 'floating' }: BadgeProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const dark = useSyncExternalStore(subscribeTheme, isYouTubeDark);
  if (variant === 'inline') {
    return (
      <div className={`ais-root ais-inline${dark ? ' ais-dark' : ''}`}>
        <InlineCard state={state} controller={controller} onSeek={onSeek} />
      </div>
    );
  }
  return <FloatingBadge state={state} controller={controller} onSeek={onSeek} dark={dark} />;
}

/** Floating launcher pinned to the top-right edge that opens a panel; used on Shorts, which have no sidebar. */
function FloatingBadge({
  state,
  controller,
  onSeek,
  dark,
}: {
  state: BadgeState;
  controller: AnalysisController;
  onSeek: (seconds: number) => void;
  dark: boolean;
}) {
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

  const band = state.phase === 'result' ? state.verdict.band : state.phase === 'consent' ? 'attention' : null;
  const label =
    state.phase === 'idle'
      ? 'Check this video for AI-style writing'
      : state.phase === 'consent'
        ? 'Allow automatic checks'
        : describeState(state);
  const wide = state.phase === 'result' && (state.verdict.chunks?.length ?? 0) > 0;

  return (
    <div className={`ais-root${dark ? ' ais-dark' : ''}`}>
      {open ? (
        <section className={`ais-panel${wide ? ' ais-panel-wide' : ''}`} role="dialog" aria-label="AI Script Check">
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
            <PanelBody state={state} controller={controller} onSeek={onSeek} />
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
