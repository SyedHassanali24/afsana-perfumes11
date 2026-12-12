import { INITIAL_EPOCH, publicApiCacheKey, publicApiCacheTtlMs } from './public-api-cache.js';

export const EDGE_PUBLIC_API_TTL_MS = 10_000;

export function publicApiEdgeCacheKey(request, siteOrigin) {
  const key = publicApiCacheKey(request, INITIAL_EPOCH);
  if (!key) return null;
  return new Request(new URL('/__afsana-edge-api-cache/' + encodeURIComponent(key), siteOrigin), { method: 'GET' });
}

// The existing public API allowlist decides which URLs can be cached. Cap all
// edge copies at ten seconds so prices, stock, settings and CMS edits refresh quickly.
export function makeCacheablePublicApiResponse(response, request) {
  const ttlMs = Math.min(EDGE_PUBLIC_API_TTL_MS, publicApiCacheTtlMs(response, request));
  if (!response || ttlMs <= 0) return null;

  const headers = new Headers(response.headers);
  headers.delete('Access-Control-Allow-Origin');
  headers.delete('Access-Control-Allow-Credentials');
  headers.delete('Vary');
  headers.delete('X-Afsana-Edge-Cache');
  headers.set('Cache-Control', 'public, max-age=' + Math.max(1, Math.floor(ttlMs / 1000)));

  return new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
