import { type CaptionText, type CaptionTrack, isAsr, pickCaptionTrack } from './captions';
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
  fetchCaptionText(url: string): Promise<CaptionText>;
  getCapturedUrl(videoId: string): string | undefined;
  refreshCaptured(): void;
  triggerCaptionLoad(track: CaptionTrack): void;
  readTranscriptFromDom(): Promise<CaptionText>;
  debug(...args: unknown[]): void;
}

/** Gets the transcript for a video by trying each fallback in order. */
export async function getTranscript(videoId: string, env: TranscriptEnv): Promise<TranscriptResponse> {
  const response = await env.waitFor(() => env.getPlayerResponse(videoId), PLAYER_WAIT_MS);
  if (!response) return { ok: false, reason: 'pending' };
  if (response.playabilityStatus?.status === 'LOGIN_REQUIRED') return { ok: false, reason: 'login' };

  const track = pickCaptionTrack(response.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []);
  if (!track) return { ok: false, reason: 'none' };

  /** Builds the success response, leaving out cue times when there are none. */
  const found = ({ text, cues }: CaptionText): TranscriptResponse => ({
    ok: true,
    transcript: {
      videoId,
      text,
      kind: isAsr(track) ? 'asr' : 'manual',
      lang: track.languageCode,
      ...(cues.length > 0 && { cues }),
    },
  });

  env.debug('track', track.languageCode, track.kind ?? 'manual');
  let captions = await env.fetchCaptionText(track.baseUrl);
  env.debug('step 2 (baseUrl) chars:', captions.text.length);
  if (captions.text) return found(captions);

  // A signed request the player already made (e.g. the viewer has captions on) costs nothing to reuse.
  env.refreshCaptured();
  const alreadyCaptured = env.getCapturedUrl(videoId);
  env.debug('step 3 (captured request):', alreadyCaptured ? 'found' : 'none');
  if (alreadyCaptured) {
    captions = await env.fetchCaptionText(alreadyCaptured);
    env.debug('step 3 chars:', captions.text.length);
    if (captions.text) return found(captions);
  }

  // The transcript panel usually reads in about a second, so it goes before the slow wait below.
  captions = await env.readTranscriptFromDom();
  env.debug('step 4 (transcript panel) chars:', captions.text.length);
  if (captions.text) return found(captions);

  // Last resort: ask the player to load captions and wait for the signed request it makes.
  if (!alreadyCaptured) {
    env.triggerCaptionLoad(track);
    const signedUrl = await env.waitFor(() => {
      env.refreshCaptured();
      return env.getCapturedUrl(videoId);
    }, CAPTURE_WAIT_MS);
    env.debug('step 5 (requested captions):', signedUrl ? 'found' : 'none');
    if (signedUrl) {
      captions = await env.fetchCaptionText(signedUrl);
      env.debug('step 5 chars:', captions.text.length);
      if (captions.text) return found(captions);
    }
  }
  return { ok: false, reason: 'gated' };
}
