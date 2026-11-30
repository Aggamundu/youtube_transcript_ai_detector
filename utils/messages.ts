import type { Transcript, TranscriptResponse, Verdict } from './types';

/** Messages the content script sends to the background worker. */
export type BackgroundRequest =
  | { type: 'getCached'; videoId: string }
  | { type: 'analyze'; transcript: Transcript };

/** Sent by the toolbar popup when it opens, so the background worker can count it (utils/analytics.ts). */
export interface PopupOpenedMessage {
  type: 'popupOpened';
}

export type BackgroundResponse =
  | { status: 'ok'; verdict: Verdict }
  | { status: 'miss' }
  | { status: 'pending' }
  | { status: 'quota' }
  | { status: 'paused' }
  | { status: 'error'; message: string };

// Window messages between the main-world script and the isolated content script.
export const WINDOW_SOURCE = 'ai-script-check';

export interface TranscriptRequestMessage {
  source: typeof WINDOW_SOURCE;
  type: 'transcript-request';
  requestId: string;
  videoId: string;
}

export interface TranscriptResponseMessage {
  source: typeof WINDOW_SOURCE;
  type: 'transcript-response';
  requestId: string;
  videoId: string;
  result: TranscriptResponse;
}
