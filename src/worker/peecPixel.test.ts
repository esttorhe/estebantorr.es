// ABOUTME: Tests for the Peec pixel relay — which requests it handles and the request it forwards to Peec.
// ABOUTME: Run with `bun test`.

import { test, expect } from 'bun:test';
import {
  isPixelRequest,
  pixelForwardInit,
  PEEC_PIXEL_EVENTS_URL,
  PEEC_PIXEL_PATH,
} from './peecPixel';

const UA = 'Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)';

function pixelRequest(headers: Record<string, string> = {}): Request {
  return new Request(`https://estebantorr.es${PEEC_PIXEL_PATH}`, {
    method: 'POST',
    headers: { 'user-agent': UA, ...headers },
    body: '{"event":"pageview"}',
  });
}

// ---------------------------------------------------------------------------
// isPixelRequest
// ---------------------------------------------------------------------------

test('POST to the pixel path is a pixel request', () => {
  expect(isPixelRequest('POST', '/api/peec-pixel')).toBe(true);
});

test('other methods and paths are not', () => {
  expect(isPixelRequest('GET', '/api/peec-pixel')).toBe(false);
  expect(isPixelRequest('POST', '/api/peec-pixel/')).toBe(false);
  expect(isPixelRequest('POST', '/about/')).toBe(false);
});

// ---------------------------------------------------------------------------
// pixelForwardInit
// ---------------------------------------------------------------------------

test('events go to the Peec pixel endpoint', () => {
  expect(PEEC_PIXEL_EVENTS_URL).toBe('https://api.peec.ai/agent-analytics/pixel-events');
});

test('forwards the body with the key, host, user agent and client IP', () => {
  const init = pixelForwardInit(
    pixelRequest({ 'cf-connecting-ip': '203.0.113.7' }),
    '{"event":"pageview"}',
    'pk_test',
  );
  expect(init.method).toBe('POST');
  expect(init.body).toBe('{"event":"pageview"}');
  expect(init.headers).toEqual({
    'content-type': 'application/json',
    'x-peec-pixel-key': 'pk_test',
    'x-peec-host': 'estebantorr.es',
    'x-peec-user-agent': UA,
    'x-peec-bot-ip': '203.0.113.7',
  });
});

// Cloudflare sets cf-connecting-ip to the real client; X-Forwarded-For is the fallback.
test('falls back to the first X-Forwarded-For address', () => {
  const init = pixelForwardInit(
    pixelRequest({ 'x-forwarded-for': ' 198.51.100.4 , 10.0.0.1' }),
    '{}',
    'pk_test',
  );
  expect((init.headers as Record<string, string>)['x-peec-bot-ip']).toBe('198.51.100.4');
});

test('missing user agent and IP are sent empty', () => {
  const request = new Request(`https://estebantorr.es${PEEC_PIXEL_PATH}`, { method: 'POST' });
  const headers = pixelForwardInit(request, '{}', 'pk_test').headers as Record<string, string>;
  expect(headers['x-peec-user-agent']).toBe('');
  expect(headers['x-peec-bot-ip']).toBe('');
});
