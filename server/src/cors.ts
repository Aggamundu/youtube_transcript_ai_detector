/**
 * CORS for the extension. The extension calls this Worker under CORS instead of holding a host permission for it,
 * so moving the Worker to a new address never makes Chrome disable the extension until users approve a new
 * permission. Only Chrome extension origins are allowed; web pages get no CORS headers and the browser blocks them.
 */

/** A Chrome extension origin: chrome-extension:// plus a 32-letter ID. */
const EXTENSION_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;

/** CORS headers for this request, or none if it does not come from a Chrome extension. */
export function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get('origin') ?? '';
  if (!EXTENSION_ORIGIN.test(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

/** Returns the response with this request's CORS headers added. */
export function withCors(response: Response, request: Request): Response {
  const headers = corsHeaders(request);
  if (Object.keys(headers).length === 0) return response;
  const out = new Response(response.body, response);
  for (const [name, value] of Object.entries(headers)) out.headers.set(name, value);
  return out;
}

/** Answers the browser's preflight for POST /analyze (sent because the body is JSON). */
export function preflight(request: Request): Response {
  return withCors(new Response(null, { status: 204 }), request);
}
