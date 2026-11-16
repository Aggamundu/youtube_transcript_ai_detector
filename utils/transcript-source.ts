import { type CaptionTrack, isAsr, pickCaptionTrack } from './captions';
import type { TranscriptResponse } from './types';

export const PLAYER_WAIT_MS = 30_000;
export const CAPTURE_WAIT_MS = 8_000;

export interface PlayerResponse {
  playabilityStatus?: { status?: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] } };
}

/** The page-specific operations the fallback chain needs; the real ones live in the main-world script. */
export interface TranscriptEnv {
  waitFor<T>(read: () => T | null | undefined, timeoutMs: number): Promise<T | null>;
  getPlayerResponse(videoId: string): PlayerResponse | null;
  fetchCaptionText(url: string): Promise<string>;
  getCapturedUrl(videoId: string): string | undefined;
  refreshCaptured(): void;
  triggerCaptionLoad(track: CaptionTrack): void;
  readTranscriptFromDom(): Promise<string>;
  debug(...args: unknown[]): void;
}

/** Gets the transcript for a video by trying each fallback in order. */
export async function getTranscript(videoId: string, env: TranscriptEnv): Promise<TranscriptResponse> {
  const response = await env.waitFor(() => env.getPlayerResponse(videoId), PLAYER_WAIT_MS);
  if (!response) return { ok: false, reason: 'pending' };
  if (response.playabilityStatus?.status === 'LOGIN_REQUIRED') return { ok: false, reason: 'login' };

  const track = pickCaptionTrack(response.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []);
  if (!track) return { ok: false, reason: 'none' };

  const found = (text: string): TranscriptResponse => ({
    ok: true,
    transcript: { videoId, text, kind: isAsr(track) ? 'asr' : 'manual', lang: track.languageCode },
  });

  env.debug('track', track.languageCode, track.kind ?? 'manual');
  let text = await env.fetchCaptionText(track.baseUrl);
  env.debug('step 2 (baseUrl) chars:', text.length);
  if (text) return found(text);

  env.refreshCaptured();
  if (!env.getCapturedUrl(videoId)) {
    env.triggerCaptionLoad(track);
    await env.waitFor(() => {
      env.refreshCaptured();
      return env.getCapturedUrl(videoId);
    }, CAPTURE_WAIT_MS);
  }
  const signedUrl = env.getCapturedUrl(videoId);
  env.debug('step 3 (captured request):', signedUrl ? 'found' : 'none');
  if (signedUrl) {
    text = await env.fetchCaptionText(signedUrl);
    env.debug('step 3 chars:', text.length);
    if (text) return found(text);
  }

  text = await env.readTranscriptFromDom();
  env.debug('step 4 (transcript panel) chars:', text.length);
  return text ? found(text) : { ok: false, reason: 'gated' };
}
