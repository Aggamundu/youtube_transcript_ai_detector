import { describe, expect, it } from 'vitest';
import { corsHeaders, preflight, withCors } from '../server/src/cors';

const EXTENSION = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

function request(origin?: string, method = 'POST'): Request {
  return new Request('https://api.aiscriptcheck.org/analyze', { method, headers: origin ? { origin } : {} });
}

describe('server CORS', () => {
  it('allows a Chrome extension origin, echoing it back', () => {
    expect(corsHeaders(request(EXTENSION))['access-control-allow-origin']).toBe(EXTENSION);
  });

  it('gives web pages and other origins no CORS headers', () => {
    expect(corsHeaders(request('https://www.youtube.com'))).toEqual({});
    expect(corsHeaders(request('chrome-extension://not-a-real-id'))).toEqual({});
    expect(corsHeaders(request())).toEqual({});
  });

  it('answers the preflight and adds headers to the real reply, keeping its status and body', async () => {
    const pre = preflight(request(EXTENSION, 'OPTIONS'));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-headers')).toBe('content-type');
    const reply = withCors(new Response('{"error":"quota"}', { status: 429 }), request(EXTENSION));
    expect(reply.status).toBe(429);
    expect(reply.headers.get('access-control-allow-origin')).toBe(EXTENSION);
    expect(await reply.text()).toBe('{"error":"quota"}');
  });
});
