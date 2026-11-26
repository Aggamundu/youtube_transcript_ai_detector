import { detectorToResult, hashTranscript, mockChunkedResult } from './analysis';
import { preflight, withCors } from './cors';
import { detectorStub } from './detector';
import { bump, type KV, today } from './limits';

export { DetectorContainer } from './detector';

interface Env {
  /** The trained classifier (ai-text-detector scripts/serve.py) running in a Cloudflare Container. */
  DETECTOR?: DurableObjectNamespace;
  /** Overrides the container with an HTTP origin, e.g. http://127.0.0.1:8000 for local dev. */
  DETECTOR_URL?: string;
  /** Sent as X-API-Key to DETECTOR_URL; must match its DETECTOR_API_KEY. Not needed for the container. */
  DETECTOR_API_KEY?: string;
  /** Bump when the classifier model or threshold changes, so cached verdicts from the old model are not reused. */
  DETECTOR_VERSION?: string;
  /** Rate-limit counters. */
  LIMITS: KV;
  /** Shared verdict cache keyed by video, transcript hash and model version. */
  CACHE: KV;
  KILL_SWITCH?: string;
  /** Set to "on" in server/.dev.vars to return a fake verdict without calling the classifier. Never set it in production. */
  MOCK_MODEL?: string;
}

const MAX_CHARS = 100_000;
const PER_INSTALL_DAILY = 100;
const PER_IP_DAILY = 100;
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_ID = /^[\w-]{11}$/;

/** Builds a JSON response. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/**
 * Calls the trained classifier's POST /score and returns its parsed JSON reply: DETECTOR_URL if set
 * (local dev), otherwise the container. The container's first request after it slept includes loading the model.
 */
async function callDetector(env: Env, videoId: string, text: string): Promise<unknown> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  const init = { method: 'POST', headers, body: JSON.stringify({ text, video_id: videoId }) };
  let response: Response;
  if (env.DETECTOR_URL) {
    if (env.DETECTOR_API_KEY) headers['x-api-key'] = env.DETECTOR_API_KEY;
    response = await fetch(`${env.DETECTOR_URL.replace(/\/+$/, '')}/score`, { ...init, signal: AbortSignal.timeout(25_000) });
  } else {
    response = await detectorStub(env.DETECTOR!).fetch('http://container/score', { ...init, signal: AbortSignal.timeout(110_000) });
  }
  if (!response.ok) throw new Error(`Detector returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

/** Handles POST /analyze: validate, check the cache and limits, score with the trained classifier, and cache the result. */
async function analyze(request: Request, env: Env): Promise<Response> {
  if (env.KILL_SWITCH === 'on') return json({ error: 'unavailable' }, 503);

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad request' }, 400);
  }
  const { videoId, text, installId } = body ?? {};
  if (!VIDEO_ID.test(videoId) || typeof text !== 'string' || !UUID.test(installId)) {
    return json({ error: 'bad request' }, 400);
  }
  if (text.length === 0 || text.length > MAX_CHARS) return json({ error: 'bad transcript size' }, 400);

  if (env.MOCK_MODEL === 'on') {
    // Dev only: fake per-chunk scores in the classifier's response shape, so the UI can be tested without it.
    return json(mockChunkedResult(text));
  }

  // The trained classifier is the only model; there is deliberately no fallback.
  if (!env.DETECTOR_URL && !env.DETECTOR) {
    console.error('[analyze] neither the DETECTOR container nor DETECTOR_URL is configured');
    return json({ error: 'detector not configured' }, 500);
  }

  const cacheKey = `v1:${videoId}:${await hashTranscript(text)}:detector/${env.DETECTOR_VERSION ?? 'v1'}`;
  const cached = await env.CACHE.get(cacheKey);
  if (cached) return new Response(cached, { headers: { 'content-type': 'application/json' } });

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const day = today();
  if (!(await bump(env.LIMITS, `install:${installId}:${day}`, PER_INSTALL_DAILY))) return json({ error: 'quota' }, 429);
  if (!(await bump(env.LIMITS, `ip:${ip}:${day}`, PER_IP_DAILY))) return json({ error: 'quota' }, 429);

  let raw;
  try {
    raw = await callDetector(env, videoId, text);
  } catch (error) {
    console.error('[analyze] detector call failed:', error);
    return json({ error: 'upstream' }, 502);
  }
  const result = detectorToResult(raw, text.trim().split(/\s+/).length);
  if (!result) return json({ error: 'bad transcript size' }, 400);
  // Report the deployed version (model, threshold and scoring rule), not just the model folder name.
  if (env.DETECTOR_VERSION) result.modelVersion = `detector/${env.DETECTOR_VERSION}`;
  const serialized = JSON.stringify(result);
  await env.CACHE.put(cacheKey, serialized, { expirationTtl: CACHE_TTL_SECONDS });
  return new Response(serialized, { headers: { 'content-type': 'application/json' } });
}

export default {
  /** Routes requests; only POST /analyze (and its CORS preflight, see cors.ts) exists. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'OPTIONS' && pathname === '/analyze') return preflight(request);
    if (request.method === 'POST' && pathname === '/analyze') return withCors(await analyze(request, env), request);
    return json({ error: 'not found' }, 404);
  },
};
