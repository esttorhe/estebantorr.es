// ABOUTME: Site Worker for estebantorr.es: serves the static build, hands agents the Markdown version, and reports AI-crawler hits to Peec.
// ABOUTME: Routing logic lives in agentMarkdown.ts, logging in crawlLog.ts, the pixel relay in peecPixel.ts; Peec calls fail open.

import {
  isAiCrawler,
  accessLogEntry,
  peecRequestInit,
  PEEC_GENERIC_ACCESS_LOG_URL,
} from './crawlLog';
import {
  prefersMarkdown,
  negotiatedMarkdownPath,
  aliasMarkdownPath,
  markdownContentType,
  markdownHeaders,
  markdownAlternateLink,
} from './agentMarkdown';
import { isIndexedPage } from '../lib/indexedPages';
import { legacyRedirect } from './redirects';
import { isPixelRequest, pixelForwardInit, PEEC_PIXEL_EVENTS_URL } from './peecPixel';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Generic webhook API key from Peec's Crawl Insights setup. Secret. */
  PEEC_API_KEY?: string;
  /** The x-org-id value from the same setup screen. Secret. */
  PEEC_ORG_ID?: string;
  /** Peec pixel key for the agent-journey pixel. Secret. */
  PEEC_PIXEL_KEY?: string;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

function reportCrawl(request: Request, response: Response, env: Env, ctx: ExecutionContext): void {
  if (!env.PEEC_API_KEY || !env.PEEC_ORG_ID) return;
  if (!isAiCrawler(request.headers.get('User-Agent'))) return;

  const country = (request as Request & { cf?: { country?: string } }).cf?.country;
  const entry = accessLogEntry(request, response.status, country, new Date());
  const init = peecRequestInit(entry, { apiKey: env.PEEC_API_KEY, orgId: env.PEEC_ORG_ID });

  ctx.waitUntil(
    fetch(PEEC_GENERIC_ACCESS_LOG_URL, { ...init, signal: AbortSignal.timeout(10_000) })
      .then((peecResponse) => {
        // Log the status only; the request carries the API key.
        if (!peecResponse.ok) console.error(`Peec access log rejected: ${peecResponse.status}`);
      })
      .catch((error: unknown) => console.error(`Peec access log failed: ${String(error)}`)),
  );
}

/** Serves a build-time index.md with the Markdown headers; a missing file passes through as-is. */
async function serveMarkdown(
  request: Request,
  env: Env,
  markdownPath: string,
  contentType: string,
): Promise<Response> {
  const url = new URL(request.url);
  const asset = await env.ASSETS.fetch(new Request(new URL(markdownPath, url), request));
  if (!asset.ok) return asset;
  const pageUrl = new URL(markdownPath.slice(0, -'index.md'.length), url).toString();
  return new Response(asset.body, { status: 200, headers: markdownHeaders(pageUrl, contentType) });
}

/** Forwards one pixel event to Peec. Always answers 204 so the page never sees an error. */
async function relayPixel(request: Request, env: Env): Promise<Response> {
  if (!env.PEEC_PIXEL_KEY) return new Response(null, { status: 204 });
  try {
    const init = pixelForwardInit(request, await request.text(), env.PEEC_PIXEL_KEY);
    const peecResponse = await fetch(PEEC_PIXEL_EVENTS_URL, {
      ...init,
      signal: AbortSignal.timeout(10_000),
    });
    // Log the status only; the request carries the pixel key.
    if (!peecResponse.ok) console.error(`Peec pixel rejected: ${peecResponse.status}`);
  } catch (error) {
    console.error(`Peec pixel failed: ${String(error)}`);
  }
  return new Response(null, { status: 204 });
}

async function serve(request: Request, env: Env): Promise<Response> {
  if (isPixelRequest(request.method, new URL(request.url).pathname)) {
    return relayPixel(request, env);
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request);

  const { pathname } = new URL(request.url);
  const accept = request.headers.get('Accept');

  const redirect = legacyRedirect(pathname);
  if (redirect) return Response.redirect(new URL(redirect, request.url).toString(), 301);

  const alias = aliasMarkdownPath(pathname);
  if (alias) return serveMarkdown(request, env, alias, markdownContentType(accept));
  if (pathname.endsWith('/index.md')) {
    return serveMarkdown(request, env, pathname, markdownContentType(accept));
  }

  const negotiated = negotiatedMarkdownPath(pathname);
  if (negotiated && prefersMarkdown(accept)) {
    const markdown = await serveMarkdown(request, env, negotiated, 'text/markdown; charset=utf-8');
    // A URL with no Markdown version (404 page, redirects) falls back to HTML.
    if (markdown.ok) return markdown;
  }

  const response = await env.ASSETS.fetch(request);
  if (!negotiated) return response;
  // Pages have two representations, so caches must key on Accept.
  const varied = new Response(response.body, response);
  varied.headers.append('Vary', 'Accept');
  // Only listed pages have an index.md, so only they advertise one.
  const isHtml = response.headers.get('Content-Type')?.startsWith('text/html') ?? false;
  if (response.ok && isHtml && isIndexedPage(pathname)) {
    const markdownUrl = new URL(negotiated, request.url).toString();
    varied.headers.append('Link', markdownAlternateLink(markdownUrl));
  }
  return varied;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const response = await serve(request, env);
    try {
      reportCrawl(request, response, env, ctx);
    } catch (error) {
      console.error(`Peec access log skipped: ${String(error)}`);
    }
    return response;
  },
};
