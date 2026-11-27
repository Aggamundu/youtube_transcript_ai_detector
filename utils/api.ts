import { SERVER, serverUrl } from './server';
import type { ApiResult, CaptionKind } from './types';

// To test a particular server (for example on public Wi-Fi), change SERVER in utils/server.ts.
export const API_URL: string = serverUrl(SERVER, import.meta.env.WXT_API_URL);
// The first check after the hosted detector has been idle waits for it to start and load the model.
const TIMEOUT_MS = 120_000;

export type ApiResponse =
  | { status: 'ok'; result: ApiResult }
  | { status: 'quota' }
  | { status: 'paused' }
  | { status: 'error'; message: string };

export interface ApiRequest {
  videoId: string;
  text: string;
  captionKind: CaptionKind;
  lang: string;
  installId: string;
}

/** Sends a transcript to the backend and maps the HTTP outcome to a typed response. */
export async function requestAnalysis(request: ApiRequest): Promise<ApiResponse> {
  try {
    const response = await fetch(`${API_URL}/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // 429 = a daily limit was hit; 503 = checks are switched off server-side (KILL_SWITCH).
    if (response.status === 429) return { status: 'quota' };
    if (response.status === 503) return { status: 'paused' };
    if (!response.ok) {
      const detail = ((await response.json().catch(() => null)) as { error?: string } | null)?.error;
      return { status: 'error', message: `Server returned ${response.status}${detail ? ` (${detail})` : ''}` };
    }
    return { status: 'ok', result: (await response.json()) as ApiResult };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'Request failed' };
  }
}
