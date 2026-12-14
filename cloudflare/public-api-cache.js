const PREFIX = 'public-api-cache:';
const EPOCH_KEY = PREFIX + 'epoch';
const INITIAL_EPOCH = 'initial';
const INTERNAL_TTL_MS = 5 * 60 * 1000;

// Cache only explicitly-public storefront data. Catalogue responses have a short TTL because
// product price and stock can change; checkout always revalidates availability on the server.
const CATALOG_TTL_MS = 10 * 1000;
const CACHEABLE_PATHS = new Set([
  '/api/cms/public',
  '/api/settings/public',
  '/api/products/featured',
]);

function catalogCacheVariant(url) {
  if (url.pathname === '/api/products') {
    const params = new URLSearchParams(url.searchParams);
    params.sort();
    const query = params.toString();
    // Keep the cache bounded to the two high-traffic, unfiltered catalogue reads.
    if (query === 'limit=12' || query === 'limit=4&sort=popular') return query;
    return null;
  }

  // Public product detail reads are keyed by their slug; admin paths have extra segments.
  if (url.pathname !== '/api/products/featured' && /^\/api\/products\/[a-z0-9][a-z0-9-]{0,79}$/i.test(url.pathname)) return '';
  return null;
}

// Only storefront origins that receive CORS access get independent cache entries.
// Untrusted or absent Origin values share one variant to prevent cache-key amplification.
const CACHEABLE_ORIGINS = new Set([
  'https://afsanaperfumes.store',
  'https://www.afsanaperfumes.store',
  'https://afsana-perfumes11.eastwala12.workers.dev',
]);

async function getPublicApiCacheEpoch(storage) {
  return (await storage.get(EPOCH_KEY)) || INITIAL_EPOCH;
}

function publicApiCacheKey(request, epoch = INITIAL_EPOCH) {
  if (!request || request.method !== 'GET') return null;
  const url = new URL(request.url);
  const catalogVariant = catalogCacheVariant(url);
  if (!CACHEABLE_PATHS.has(url.pathname) && catalogVariant === null) return null;

  // Only the two known catalogue query shapes and individual public product slugs are cached.
  // This prevents arbitrary search/filter URLs from creating unbounded storage variants.
  const requestOrigin = request.headers.get('Origin') || '';
  const origin = CACHEABLE_ORIGINS.has(requestOrigin) ? requestOrigin : '';
  const variant = catalogVariant === null ? '' : ':' + encodeURIComponent(catalogVariant);
  // The epoch prevents an older in-flight GET from repopulating cache after a write.
  return PREFIX + encodeURIComponent(epoch) + ':' + encodeURIComponent(origin) + ':' + encodeURIComponent(url.pathname) + variant;
}

function publicApiCacheTtlMs(response, request) {
  if (!response || response.status !== 200 || response.headers.has('Set-Cookie')) return 0;
  const policy = String(response.headers.get('Cache-Control') || '').toLowerCase();
  if (!/\bpublic\b/.test(policy) || /\b(private|no-store)\b/.test(policy)) return 0;
  const maxAge = policy.match(/(?:^|,)\s*max-age\s*=\s*"?([0-9]+)"?/);
  if (!maxAge) return 0;
  const declaredTtlMs = Number(maxAge[1]) * 1000;
  if (!Number.isFinite(declaredTtlMs) || declaredTtlMs <= 0) return 0;
  // Stock and price are included in catalogue payloads, so cap their server-side cache at 10 seconds.
  const isCatalogRequest = request && catalogCacheVariant(new URL(request.url)) !== null;
  const ttlCeiling = isCatalogRequest ? CATALOG_TTL_MS : INTERNAL_TTL_MS;
  return Math.min(ttlCeiling, declaredTtlMs);
}

function publicApiCacheable(response, request) {
  return publicApiCacheTtlMs(response, request) > 0;
}

async function readPublicApiCache(storage, request, now = Date.now(), epoch) {
  const keyEpoch = epoch === undefined ? await getPublicApiCacheEpoch(storage) : epoch;
  const key = publicApiCacheKey(request, keyEpoch);
  if (!key) return null;
  const entry = await storage.get(key);
  if (!entry) return null;

  if (!Number.isFinite(entry.expiresAt) || entry.expiresAt <= now) {
    await storage.delete(key);
    return null;
  }

  const headers = new Headers(entry.headers || []);
  const ageSeconds = Number.isFinite(entry.createdAt)
    ? Math.max(0, Math.floor((now - entry.createdAt) / 1000))
    : 0;
  if (ageSeconds > 0) {
    const policy = String(headers.get('Cache-Control') || '');
    const adjustedPolicy = policy
      .replace(/(^|,)\s*max-age\s*=\s*"?([0-9]+)"?/i, (_match, separator, seconds) =>
        `${separator}${separator ? ' ' : ''}max-age=${Math.max(0, Number(seconds) - ageSeconds)}`)
      .replace(/(^|,)\s*stale-while-revalidate\s*=\s*"?([0-9]+)"?/i, (_match, separator, seconds) =>
        `${separator}${separator ? ' ' : ''}stale-while-revalidate=${Math.max(0, Number(seconds) - ageSeconds)}`);
    if (adjustedPolicy) headers.set('Cache-Control', adjustedPolicy);
  }

  return new Response(entry.body, {
    status: entry.status,
    statusText: entry.statusText || '',
    headers,
  });
}

async function writePublicApiCache(storage, request, response, now = Date.now(), epoch) {
  const keyEpoch = epoch === undefined ? await getPublicApiCacheEpoch(storage) : epoch;
  const key = publicApiCacheKey(request, keyEpoch);
  const ttlMs = publicApiCacheTtlMs(response, request);
  if (!key || ttlMs <= 0) return false;

  // A response started before an explicit purge must not restore stale content after the epoch changes.
  const activeEpoch = await getPublicApiCacheEpoch(storage);
  if (activeEpoch !== keyEpoch) return false;

  const body = await response.clone().text();
  await storage.put(key, {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers.entries()],
    body,
    createdAt: now,
    expiresAt: now + ttlMs,
  });
  return true;
}

async function clearPublicApiCache(storage) {
  // Rotate the namespace first: older in-flight reads can only write under the old epoch.
  await storage.put(EPOCH_KEY, crypto.randomUUID());
  const pageSize = 1000;
  let startAfter;
  let deleted = 0;
  while (true) {
    const entries = await storage.list({
      prefix: PREFIX,
      limit: pageSize,
      ...(startAfter ? { startAfter } : {}),
    });
    const keys = [...entries.keys()];
    if (!keys.length) break;
    for (const key of keys) {
      if (key !== EPOCH_KEY && await storage.delete(key)) deleted += 1;
    }
    if (keys.length < pageSize) break;
    const nextStartAfter = keys[keys.length - 1];
    if (nextStartAfter === startAfter) break;
    startAfter = nextStartAfter;
  }
  return deleted;
}

export {
  PREFIX,
  EPOCH_KEY,
  INITIAL_EPOCH,
  CACHEABLE_PATHS,
  CACHEABLE_ORIGINS,
  INTERNAL_TTL_MS,
  CATALOG_TTL_MS,
  catalogCacheVariant,
  getPublicApiCacheEpoch,
  publicApiCacheKey,
  publicApiCacheTtlMs,
  publicApiCacheable,
  readPublicApiCache,
  writePublicApiCache,
  clearPublicApiCache,
};
