const IMMUTABLE_MEDIA_PATH = /^\/api\/media\/[a-f0-9]{24}$/;

export function isCacheableMediaRequest(request) {
  if (!request || request.method !== 'GET') return false;
  try {
    return IMMUTABLE_MEDIA_PATH.test(new URL(request.url).pathname);
  } catch {
    return false;
  }
}

export function mediaCacheKeyUrl(siteOrigin, pathname) {
  const url = new URL(pathname, siteOrigin);
  url.search = '';
  url.hash = '';
  return url.toString();
}

// Cache only public, immutable image responses. Strip request-specific CORS
// headers from the stored copy; the Worker adds the correct CORS headers per hit.
export function makeCacheableMediaResponse(response) {
  if (!response || response.status !== 200 || response.headers.has('Set-Cookie')) return null;
  const contentType = String(response.headers.get('Content-Type') || '').toLowerCase();
  const policy = String(response.headers.get('Cache-Control') || '').toLowerCase();
  if (!contentType.startsWith('image/')) return null;
  if (!/\bpublic\b/.test(policy) || !/\bimmutable\b/.test(policy) || /\b(?:private|no-store)\b/.test(policy)) return null;

  const headers = new Headers(response.headers);
  headers.delete('Access-Control-Allow-Origin');
  headers.delete('Access-Control-Allow-Credentials');
  headers.delete('Vary');
  headers.delete('X-Afsana-Edge-Cache');
  return new Response(response.clone().body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
