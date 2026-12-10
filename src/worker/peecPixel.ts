// ABOUTME: Pure logic for the Peec pixel relay: the browser script posts agent events here, the Worker forwards them to Peec.
// ABOUTME: Adds the secret pixel key plus the visitor's user agent and IP so Peec can tell agents from people.

export const PEEC_PIXEL_PATH = '/api/peec-pixel';
export const PEEC_PIXEL_EVENTS_URL = 'https://api.peec.ai/agent-analytics/pixel-events';

export function isPixelRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === PEEC_PIXEL_PATH;
}

/**
 * The visitor's IP. Cloudflare puts the real client in cf-connecting-ip;
 * X-Forwarded-For's first entry is the fallback.
 */
function clientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  return headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
}

/** The request that forwards one pixel event body to Peec. */
export function pixelForwardInit(request: Request, body: string, pixelKey: string): RequestInit {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-peec-pixel-key': pixelKey,
      'x-peec-host': new URL(request.url).host,
      'x-peec-user-agent': request.headers.get('user-agent') ?? '',
      'x-peec-bot-ip': clientIp(request.headers),
    },
    body,
  };
}
