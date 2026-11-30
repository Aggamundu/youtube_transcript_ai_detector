import { browser } from 'wxt/browser';
import { trackMany } from './analytics';
import { requestAnalysis } from './api';
import { getCachedVerdict, setCachedVerdict } from './cache';
import { buildChunkScores, cueWordStarts, sanitizeChunks, sanitizeCues, sanitizeProbability } from './chunks';
import type { BackgroundRequest, BackgroundResponse } from './messages';
import { getSettings } from './settings';
import { cleanTranscript, gateTranscript, MAX_CHARS } from './transcript-gate';
import type { Transcript, Verdict } from './types';

export const INFLIGHT_WINDOW_MS = 35_000;
const LOCAL_MODEL_VERSION = 'local-gate';

/** Builds the verdict shown when the local gate rejects a transcript. */
function insufficientVerdict(transcript: Transcript, reason: 'language' | 'too-short', wordCount: number): Verdict {
  return {
    band: 'insufficient',
    signals: [],
    captionKind: transcript.kind,
    wordCount,
    reason,
    modelVersion: LOCAL_MODEL_VERSION,
    analyzedAt: Date.now(),
  };
}

/** Claims the in-flight slot for a video, returning false when a recent request already holds it. */
async function claimInflight(videoId: string, now: number): Promise<boolean> {
  const key = `inflight:${videoId}`;
  const held = (await browser.storage.session.get(key))[key] as number | undefined;
  if (held && now - held < INFLIGHT_WINDOW_MS) return false;
  await browser.storage.session.set({ [key]: now });
  return true;
}

/** Runs the gate, backend call and caching for one transcript. */
async function analyze(transcript: Transcript): Promise<BackgroundResponse> {
  const cached = await getCachedVerdict(transcript.videoId);
  if (cached) return { status: 'ok', verdict: cached };

  const text = cleanTranscript(transcript.text).slice(0, MAX_CHARS);
  const gate = gateTranscript(text, transcript.lang);
  if (!gate.ok) {
    const verdict = insufficientVerdict(transcript, gate.reason, gate.wordCount);
    await setCachedVerdict(transcript.videoId, verdict);
    return { status: 'ok', verdict };
  }

  if (!(await claimInflight(transcript.videoId, Date.now()))) return { status: 'pending' };
  try {
    const { installId } = await getSettings();
    const response = await requestAnalysis({
      videoId: transcript.videoId,
      text,
      captionKind: transcript.kind,
      lang: transcript.lang,
      installId,
    });
    if (response.status !== 'ok') return response;
    // Chunk ranges come from the backend, so validate them against the text we actually sent.
    const wordStarts = cueWordStarts(transcript.text, sanitizeCues(transcript.cues, transcript.text.length), cleanTranscript);
    const chunks = buildChunkScores(text, sanitizeChunks(response.result.chunks, gate.wordCount), wordStarts);
    const probability = sanitizeProbability(response.result.probability);
    const verdict: Verdict = {
      band: response.result.band,
      signals: Array.isArray(response.result.signals) ? response.result.signals : [],
      ...(probability !== undefined && { probability }),
      ...(chunks.length > 0 && { chunks }),
      captionKind: transcript.kind,
      wordCount: gate.wordCount,
      modelVersion: response.result.modelVersion,
      analyzedAt: Date.now(),
    };
    // Mock results from the dev server must not be remembered, or they would hide real results later.
    if (verdict.modelVersion !== 'mock') await setCachedVerdict(transcript.videoId, verdict);
    return { status: 'ok', verdict };
  } finally {
    await browser.storage.session.remove(`inflight:${transcript.videoId}`);
  }
}

/** Counts a result shown on a video page (no video ID is sent), and a flag when it is likely or possibly AI. */
function trackVerdict(verdict: Verdict, source: 'cache' | 'server') {
  if (verdict.band === 'insufficient') return;
  const params = { band: verdict.band, source, sections: verdict.chunks?.length ?? 0 };
  const flagged = verdict.band === 'many' || verdict.band === 'some';
  void trackMany([
    { name: 'script_scanned', params },
    ...(flagged ? [{ name: 'ai_flagged' as const, params }] : []),
  ]);
}

/** Handles one message from a content script. */
export async function handleRequest(request: BackgroundRequest): Promise<BackgroundResponse> {
  if (request.type === 'getCached') {
    const verdict = await getCachedVerdict(request.videoId);
    if (verdict) trackVerdict(verdict, 'cache');
    return verdict ? { status: 'ok', verdict } : { status: 'miss' };
  }
  const response = await analyze(request.transcript);
  if (response.status === 'ok') trackVerdict(response.verdict, 'server');
  return response;
}
