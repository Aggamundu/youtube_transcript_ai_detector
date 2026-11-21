import type {
  BackgroundRequest,
  BackgroundResponse,
  TranscriptRequestMessage,
  TranscriptResponseMessage,
} from '@/utils/messages';
import { WINDOW_SOURCE } from '@/utils/messages';
import { getSettings, updateSettings } from '@/utils/settings';
import type { BadgeState, TranscriptResponse } from '@/utils/types';

const TRANSCRIPT_TIMEOUT_MS = 40_000;
const PENDING_RETRY_MS = 2_000;
const PENDING_RETRIES = 6;
const MAX_TRANSCRIPT_CHARS = 200_000;

/** Sends a typed message to the background worker. */
function askBackground(request: BackgroundRequest): Promise<BackgroundResponse> {
  return browser.runtime.sendMessage(request);
}

/** Asks the main-world script for a video's transcript and validates what comes back. */
function requestTranscript(videoId: string): Promise<TranscriptResponse> {
  return new Promise((resolve) => {
    const requestId = crypto.randomUUID();
    const finish = (result: TranscriptResponse) => {
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      const data = event.data as Partial<TranscriptResponseMessage> | null;
      if (event.source !== window || data?.source !== WINDOW_SOURCE || data.type !== 'transcript-response') return;
      if (data.requestId !== requestId || data.videoId !== videoId) return;
      const result = data.result;
      if (result?.ok === true) {
        const t = result.transcript;
        const valid =
          t?.videoId === videoId && typeof t.text === 'string' && t.text.length <= MAX_TRANSCRIPT_CHARS;
        finish(valid ? result : { ok: false, reason: 'gated' });
      } else {
        finish({ ok: false, reason: result?.reason ?? 'gated' });
      }
    };
    const timer = setTimeout(() => finish({ ok: false, reason: 'pending' }), TRANSCRIPT_TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    const message: TranscriptRequestMessage = {
      source: WINDOW_SOURCE,
      type: 'transcript-request',
      requestId,
      videoId,
    };
    window.postMessage(message, location.origin);
  });
}

/** Drives the check for one video and exposes its state to the badge; stale results after dispose are dropped. */
export class AnalysisController {
  private state: BadgeState = { phase: 'idle' };
  private listeners = new Set<() => void>();
  private disposed = false;
  private autoTimer: ReturnType<typeof setTimeout> | undefined;

  /** Creates a controller for one video. */
  constructor(readonly videoId: string) {}

  /** Returns the current state; the reference changes only when the state does. */
  getState = (): BadgeState => this.state;

  /** Registers a change listener and returns a function that removes it. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Replaces the state and notifies listeners unless the controller was disposed. */
  private setState(next: BadgeState) {
    if (this.disposed) return;
    this.state = next;
    this.listeners.forEach((listener) => listener());
  }

  /** Shows a cached verdict if there is one, and otherwise schedules the automatic check (or asks for consent first). */
  async init(autoDwellMs: number) {
    const cached = await askBackground({ type: 'getCached', videoId: this.videoId }).catch(() => null);
    if (cached?.status === 'ok') {
      this.setState({ phase: 'result', verdict: cached.verdict });
      return;
    }
    const settings = await getSettings();
    if (settings.autoAnalyze && !settings.disclosureAccepted) {
      // Auto-check is on but nothing may be sent yet; the launcher flags that one-time consent is needed.
      if (this.state.phase === 'idle') this.setState({ phase: 'consent' });
      return;
    }
    if (settings.autoAnalyze) {
      // Skip the automatic check if the user already started one from the launcher.
      this.autoTimer = setTimeout(() => {
        if (this.state.phase === 'idle') void this.run();
      }, autoDwellMs);
    }
  }

  /** Starts a check, asking for consent first if the user has not seen the disclosure. */
  async run() {
    if (this.state.phase === 'loading') return;
    const settings = await getSettings();
    if (!settings.disclosureAccepted) {
      this.setState({ phase: 'consent' });
      return;
    }
    this.setState({ phase: 'loading' });

    const transcript = await requestTranscript(this.videoId);
    if (!transcript.ok) {
      this.setState({ phase: 'unavailable', reason: transcript.reason });
      return;
    }

    for (let attempt = 0; attempt <= PENDING_RETRIES; attempt++) {
      let response: BackgroundResponse;
      try {
        response = await askBackground({ type: 'analyze', transcript: transcript.transcript });
      } catch (error) {
        this.setState({ phase: 'error', message: error instanceof Error ? error.message : 'Request failed' });
        return;
      }
      if (this.disposed) return;
      if (response.status === 'ok') return this.setState({ phase: 'result', verdict: response.verdict });
      if (response.status === 'quota') return this.setState({ phase: 'quota' });
      if (response.status === 'paused') return this.setState({ phase: 'paused' });
      if (response.status === 'error') return this.setState({ phase: 'error', message: response.message });
      await new Promise((resolve) => setTimeout(resolve, PENDING_RETRY_MS));
    }
    this.setState({ phase: 'error', message: 'The check is taking too long.' });
  }

  /** Records that the user accepted the disclosure and starts the check. */
  async acceptAndRun() {
    await updateSettings({ disclosureAccepted: true });
    await this.run();
  }

  /** Stops timers and ignores any result that arrives later. */
  dispose() {
    this.disposed = true;
    clearTimeout(this.autoTimer);
    this.listeners.clear();
  }
}
