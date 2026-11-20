import {
  buildUserMessage,
  detectorToResult,
  hashTranscript,
  MODEL,
  MODEL_VERSION,
  mockChunkedResult,
  parseModelReply,
  SYSTEM_PROMPT,
} from './analysis';
import { bump, type KV, overSpendCap, recordSpend, today } from './limits';

interface Env {
  /** Origin of the trained classifier (ai-text-detector scripts/serve.py), e.g. http://127.0.0.1:8000. When set it replaces the Haiku call. */
  DETECTOR_URL?: string;
  /** Sent as X-API-Key to the classifier; must match its DETECTOR_API_KEY. */
  DETECTOR_API_KEY?: string;
  /** Bump when the classifier model or threshold changes, so cached verdicts from the old model are not reused. */
  DETECTOR_VERSION?: string;
  ANTHROPIC_API_KEY?: string;
  /** Rate-limit counters and the spend total. */
  LIMITS: KV;
  /** Shared verdict cache keyed by video, transcript hash and model version. */
  CACHE: KV;
  KILL_SWITCH?: string;
  /** Set to "on" in server/.dev.vars to return a fake verdict without calling the model. Never set it in production. */
  MOCK_MODEL?: string;
  /** Daily cap on estimated spend, in US dollars. */
  DAILY_SPEND_CAP_USD?: string;
  /** Model prices in US dollars per million tokens; defaults are Claude Haiku 5.5 list prices for prompts up to 100K tokens. */
  PRICE_IN_PER_MTOK?: string;
  PRICE_OUT_PER_MTOK?: string;
}

const MAX_CHARS = 100_000;
const PER_INSTALL_DAILY = 20;
const PER_IP_DAILY = 100;
const CACHE_TTL_SECONDS = 60 * 60 * 24 * 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VIDEO_ID = /^[\w-]{11}$/;

/** Builds a JSON response. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** Calls the Anthropic Messages API and returns the reply text with token usage. */
async function callModel(env: Env, text: string) {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY ?? '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL,
      // Haiku 5.5 thinks by default and thinking tokens count against max_tokens, so keep effort low and leave room.
      max_tokens: 2000,
      output_config: { effort: 'low' },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: buildUserMessage(text) }],
    }),
  });
  if (!response.ok) throw new Error(`Model API returned ${response.status}: ${(await response.text()).slice(0, 500)}`);
  const data: any = await response.json();
  const reply = (data.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  return { reply, inputTokens: data.usage?.input_tokens ?? 0, outputTokens: data.usage?.output_tokens ?? 0 };
}

/** Calls the trained classifier's POST /score and returns its parsed JSON reply. */
async function callDetector(env: Env, videoId: string, text: string): Promise<unknown> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (env.DETECTOR_API_KEY) headers['x-api-key'] = env.DETECTOR_API_KEY;
  const response = await fetch(`${env.DETECTOR_URL!.replace(/\/+$/, '')}/score`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text, video_id: videoId }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Detector returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
  return response.json();
}

/** Handles POST /analyze: validate, check caches and limits, classify, and cache the result. */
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
    // Dev only: lets the extension be tested end to end without spending API credit. Not limited, not cached.
    // Returns per-chunk scores in the classifier's response shape so the breakdown UI can be exercised.
    return json(mockChunkedResult(text));
  }

  const useDetector = Boolean(env.DETECTOR_URL);
  const version = useDetector ? `detector/${env.DETECTOR_VERSION ?? 'v1'}` : MODEL_VERSION;
  const cacheKey = `v1:${videoId}:${await hashTranscript(text)}:${version}`;
  const cached = await env.CACHE.get(cacheKey);
  if (cached) return new Response(cached, { headers: { 'content-type': 'application/json' } });

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const day = today();
  if (!(await bump(env.LIMITS, `install:${installId}:${day}`, PER_INSTALL_DAILY))) return json({ error: 'quota' }, 429);
  if (!(await bump(env.LIMITS, `ip:${ip}:${day}`, PER_IP_DAILY))) return json({ error: 'quota' }, 429);

  if (useDetector) {
    let raw;
    try {
      raw = await callDetector(env, videoId, text);
    } catch (error) {
      console.error('[analyze] detector call failed:', error);
      return json({ error: 'upstream' }, 502);
    }
    const result = detectorToResult(raw, text.trim().split(/\s+/).length);
    if (!result) return json({ error: 'bad transcript size' }, 400);
    const serialized = JSON.stringify(result);
    await env.CACHE.put(cacheKey, serialized, { expirationTtl: CACHE_TTL_SECONDS });
    return new Response(serialized, { headers: { 'content-type': 'application/json' } });
  }

  const capMicroUsd = Number(env.DAILY_SPEND_CAP_USD ?? 5) * 1_000_000;
  if (await overSpendCap(env.LIMITS, capMicroUsd)) return json({ error: 'capacity' }, 503);

  let model;
  try {
    model = await callModel(env, text);
  } catch (error) {
    console.error('[analyze] model call failed:', error);
    return json({ error: 'upstream' }, 502);
  }
  // Dollars per million tokens equals micro-dollars per token.
  const priceIn = Number(env.PRICE_IN_PER_MTOK ?? 0.1);
  const priceOut = Number(env.PRICE_OUT_PER_MTOK ?? 0.5);
  await recordSpend(env.LIMITS, model.inputTokens * priceIn + model.outputTokens * priceOut);

  const result = parseModelReply(model.reply, text);
  if (!result) {
    console.error('[analyze] unparseable model reply:', model.reply.slice(0, 500));
    return json({ error: 'unparseable' }, 502);
  }

  const serialized = JSON.stringify(result);
  await env.CACHE.put(cacheKey, serialized, { expirationTtl: CACHE_TTL_SECONDS });
  return new Response(serialized, { headers: { 'content-type': 'application/json' } });
}

export default {
  /** Routes requests; only POST /analyze exists. */
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'POST' && pathname === '/analyze') return analyze(request, env);
    return json({ error: 'not found' }, 404);
  },
};
