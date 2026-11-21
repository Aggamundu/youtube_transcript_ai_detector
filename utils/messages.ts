import type { BadgeState, Transcript, TranscriptResponse, Verdict } from './types';

/** Messages the content script sends to the background worker. */
export type BackgroundRequest =
  | { type: 'getCached'; videoId: string }
  | { type: 'analyze'; transcript: Transcript };

export type BackgroundResponse =
  | { status: 'ok'; verdict: Verdict }
  | { status: 'miss' }
  | { status: 'pending' }
  | { status: 'quota' }
  | { status: 'paused' }
  | { status: 'error'; message: string };

/** Message the popup sends to the content script of the active tab. */
export interface StatusRequest {
  type: 'getStatus';
}

export interface StatusResponse {
  videoId: string | null;
  state: BadgeState;
}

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
