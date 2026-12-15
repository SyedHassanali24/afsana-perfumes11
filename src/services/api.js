import { sendAnalyticsEvent } from '../shop/trafficTracking';
import { safeApiPath, shouldCaptureApiError } from './apiTelemetry';
import { isAdminPwaRuntime, isOfflineCacheablePath, loadOfflineReadSnapshot, saveOfflineReadSnapshot, queueOfflineThreshold } from '../offline/adminOfflineStore';
// Single fetch wrapper for the whole frontend. Cookies carry the session (HTTP-only), never tokens in JS.
export class ApiError extends Error {
  constructor(status, code, message, details) { super(message); this.status = status; this.code = code; this.details = details; }
}

const API_ORIGIN = (import.meta.env.VITE_API_ORIGIN || window.location.origin).replace(/\/$/, "");
const inflightGets = new Map();
const memoryGets = new Map();
let cacheGeneration = 0;
const CACHE_EVENT = 'afsana:cache-change';
const PERSIST_PREFIX = 'afsana-api-cache:';
const API_CACHE_SYNC_CHANNEL = 'afsana-api-cache-sync';
const API_CACHE_SYNC_KEY = 'afsana-api-cache-cleared';
let apiCacheBroadcastChannel = null;
export const CMS_CONTENT_CHANGED_EVENT = 'afsana:cms-content-changed';
export const CMS_CONTENT_CHANGED_CHANNEL = 'afsana-cms-content';
export const CMS_CONTENT_CHANGED_STORAGE_KEY = 'afsana:cms-content-changed';
let cmsContentBroadcastChannel = null;

// Short, browser-local GET caching prevents repeated admin reads when navigating the dashboard.
// Identity-bound routes are deliberately excluded; the cache is cleared on every auth transition.
const NEVER_CACHE_PATHS = [
  /^\/auth(?:\/|$)/,
  /^\/account(?:\/|$)/,
  /^\/cart(?:\/|$)/,
  /^\/wishlist(?:\/|$)/,
  /^\/returns\/mine(?:\/|$)/,
  /^\/orders\/track(?:\/|$)/,
  /^\/growth\/me(?:\/|$)/,
  /^\/reviews\/mine(?:\/|$)/,
  /^\/backup(?:\/|$)/,
  /^\/analytics\/security(?:\/|$)/,
  /^\/staff\/[^/]+\/sessions(?:\/|$)/,
];

function isNeverCachePath(path) {
  const p = String(path || '').split('?')[0];
  return NEVER_CACHE_PATHS.some((pattern) => pattern.test(p));
}

function defaultCacheTtl(path) {
  const p = String(path || '').split('?')[0];
  if (isNeverCachePath(p)) return 0;
  if (p === '/analytics/dashboard') return 10000;
  if (p === '/analytics/sources') return 60000;
  if (p === '/accountant/admin/report') return 30000;
  if (p === '/products' || (p.startsWith('/products/') && !p.startsWith('/products/admin/'))) return 15000;
  if (p === '/cms/public') return 1000;
  if (p === '/settings/public' || p.startsWith('/taxonomy/public/') || p.startsWith('/reviews/product/')) return 30000;
  if (p.includes('/admin/') || p.startsWith('/inventory') || p.startsWith('/staff') || p.startsWith('/roles') || p.startsWith('/customers') || p.startsWith('/finance') || p.startsWith('/shipping') || p.startsWith('/analytics/')) return 3000;
  return 0;
}

function loadPersistent(key) {
  try {
    const raw = sessionStorage.getItem(PERSIST_PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw);
    if (!entry || entry.expiresAt <= Date.now()) { sessionStorage.removeItem(PERSIST_PREFIX + key); return null; }
    memoryGets.set(key, entry);
    return entry;
  } catch { return null; }
}
function persistCache(key, entry) {
  try { sessionStorage.setItem(PERSIST_PREFIX + key, JSON.stringify(entry)); } catch {}
}

function cacheBytes() {
  let bytes = 0;
  for (const [key, entry] of memoryGets) {
    try { bytes += new Blob([key, JSON.stringify(entry.data)]).size; } catch {}
  }
  return bytes;
}
function emitCacheChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(CACHE_EVENT, { detail: getApiCacheStats() }));
}
export function getApiCacheStats() {
  const now = Date.now();
  let active = 0;
  for (const entry of memoryGets.values()) if (entry.expiresAt > now) active += 1;
  return { entries: memoryGets.size, active, bytes: cacheBytes() };
}
function clearLocalApiCache() {
  cacheGeneration += 1;
  inflightGets.clear();
  memoryGets.clear();
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(PERSIST_PREFIX)) sessionStorage.removeItem(key);
    }
  } catch {}
  emitCacheChange();
}

export function clearApiCache({ broadcast = true } = {}) {
  clearLocalApiCache();
  if (broadcast && typeof window !== 'undefined') {
    try {
      apiCacheBroadcastChannel ||= new BroadcastChannel(API_CACHE_SYNC_CHANNEL);
      apiCacheBroadcastChannel.postMessage({ type: 'clear' });
    } catch {}
    try {
      window.localStorage.setItem(API_CACHE_SYNC_KEY, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    } catch {}
  }
}
if (typeof window !== 'undefined') {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      apiCacheBroadcastChannel ||= new BroadcastChannel(API_CACHE_SYNC_CHANNEL);
      apiCacheBroadcastChannel.addEventListener('message', (event) => {
        if (event.data?.type === 'clear') clearApiCache({ broadcast: false });
      });
    }
  } catch {}
  window.addEventListener('storage', (event) => {
    if (event.key === API_CACHE_SYNC_KEY) clearApiCache({ broadcast: false });
  });
}
export { CACHE_EVENT };

function notifyCmsContentChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CMS_CONTENT_CHANGED_EVENT));
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      cmsContentBroadcastChannel ||= new BroadcastChannel(CMS_CONTENT_CHANGED_CHANNEL);
      cmsContentBroadcastChannel.postMessage({ type: 'cms-content-changed' });
      return;
    }
  } catch { /* use the storage event when BroadcastChannel is unavailable */ }
  try {
    window.localStorage.setItem(CMS_CONTENT_CHANGED_STORAGE_KEY, `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  } catch { /* storage restrictions must not block a successful CMS save */ }
}

const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504, 520, 522, 523, 524]);
const RETRY_DELAYS_MS = [250, 750];
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PENDING_IDEMPOTENCY_PREFIX = 'afsana-pending-idempotency:';
const pendingIdempotencyKeys = new Map();

function needsIdempotencyKey(method, path) {
  if (method !== 'POST') return false;
  const clean = String(path || '').split('?')[0];
  return clean === '/agent-operations/sales' ||
    clean === '/agent-operations/transfers' ||
    clean === '/agent-operations/franchise-supplies' ||
    /^\/agent-operations\/franchise-supplies\/[^/]+\/payments$/.test(clean) ||
    clean === '/agent-commissions/settlements' ||
    /^\/employee-payroll\/runs\/[^/]+\/payments$/.test(clean);
}

function fallbackFingerprint(value) {
  let first = 2166136261;
  let second = 2246822519;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489917);
  }
  return (first >>> 0).toString(16) + (second >>> 0).toString(16);
}

function fingerprintSafeValue(value) {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(fingerprintSafeValue);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      if (!/(password|token|secret|otp|authorization)/i.test(key) && value[key] !== undefined) {
        out[key] = fingerprintSafeValue(value[key]);
      }
      return out;
    }, {});
  }
  return value;
}

async function fingerprintRequest(path, body) {
  // Secret-bearing fields are deliberately excluded; only non-sensitive request
  // content is hashed to recover a pending key after a network interruption.
  const serialized = JSON.stringify({ path, body: fingerprintSafeValue(body ?? null) });
  try {
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return fallbackFingerprint(serialized);
  }
}

function newIdempotencyKey() {
  try {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return 'afsana-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 18);
  }
}

async function pendingIdempotencyKey(path, body) {
  const signature = await fingerprintRequest(path, body);
  const storageKey = PENDING_IDEMPOTENCY_PREFIX + path + ':' + signature;
  const memoryKey = storageKey;
  const inFlight = pendingIdempotencyKeys.get(memoryKey);
  if (inFlight) return inFlight;

  let key = '';
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.signature === signature && /^[A-Za-z0-9._:-]{8,128}$/.test(saved.key || '')) {
      key = saved.key;
    }
  } catch { /* start a fresh request key if session storage is unavailable */ }
  if (!key) key = newIdempotencyKey();

  const pending = { key, storageKey, memoryKey };
  pendingIdempotencyKeys.set(memoryKey, pending);
  try { sessionStorage.setItem(storageKey, JSON.stringify({ signature, key })); } catch {}
  return pending;
}

function clearPendingIdempotencyKey(pending) {
  if (!pending?.storageKey) return;
  if (pending.memoryKey) pendingIdempotencyKeys.delete(pending.memoryKey);
  try {
    const saved = JSON.parse(sessionStorage.getItem(pending.storageKey) || 'null');
    if (saved?.key === pending.key) sessionStorage.removeItem(pending.storageKey);
  } catch {}
}

function retryDelay(response, attempt) {
  const retryAfter = response?.headers?.get('Retry-After');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(2500, seconds * 1000);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date)) return Math.min(2500, Math.max(0, date - Date.now()));
  }
  return RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)] + Math.floor(Math.random() * 100);
}

async function executeRequest(url, path, options) {
  const { method = 'GET', body, idempotencyKey, retryable = method === 'GET' } = options;
  // Keep the JSON request body as a string. The custom ReadableStream used
  // for media writes caused Cloudflare FixedLengthStream byte-count errors.
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);
  const maxAttempts = retryable ? 3 : 1;
  let res = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      res = await fetch(url, {
        method,
        // API freshness is controlled by the app's explicit memory/session cache;
        // bypass the browser HTTP cache so CMS publish/hide changes cannot remain stale.
        cache: 'no-store',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'afsana', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
        body: serializedBody,
      });
    } catch {
      if (attempt + 1 < maxAttempts) {
        await wait(retryDelay(null, attempt));
        continue;
      }
      if (shouldCaptureApiError(path, 0)) sendAnalyticsEvent('api_error', { apiPath: safeApiPath(path), errorType: 'NETWORK', errorMessage: 'A storefront API request could not connect.', status: '0' });
      throw new ApiError(0, 'NETWORK', 'Network error. Please check your connection.', { attempts: maxAttempts });
    }

    if (retryable && RETRYABLE_HTTP_STATUSES.has(res.status) && attempt + 1 < maxAttempts) {
      await wait(retryDelay(res, attempt));
      continue;
    }
    break;
  }

  let data = null;
  try { data = await res.json(); } catch { /* non-JSON */ }
  if (!res.ok || !data || !data.success) {
    const e = (data && data.error) || {};
    if (shouldCaptureApiError(path, res.status)) sendAnalyticsEvent('api_error', { apiPath: safeApiPath(path), errorType: String(e.code || res.status), errorMessage: 'A storefront API request returned an error.', status: String(res.status) });
    const staffPath = !/^\/(account|cart|wishlist|returns\/mine)(\/|$)/.test(path);
    if (staffPath && res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/me')) window.dispatchEvent(new Event('afsana:unauthorized'));
    if (staffPath && e.code === 'PASSWORD_CHANGE_REQUIRED') window.dispatchEvent(new Event('afsana:must-change-password'));
    throw new ApiError(res.status, e.code || 'ERROR', e.message || 'Something went wrong. Please try again.', e.details);
  }
  return data;
}
export async function api(path, { method = 'GET', body, query, idempotencyKey, cacheTtl = 0, retryable, offlineQueue, offlineSync = false, offlineLabel, offlineSku } = {}) {
  const url = new URL(`/api${path}`, API_ORIGIN);
  Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });

  const thresholdMatch = String(path || '').match(/^\/inventory\/([a-f0-9]{24})\/threshold$/i);
  const queueThreshold = isAdminPwaRuntime() &&
    offlineQueue === 'inventory.threshold' &&
    method === 'PATCH' &&
    Boolean(thresholdMatch) &&
    Boolean(body && body.expectedUpdatedAt !== undefined);

  if (queueThreshold && !idempotencyKey) idempotencyKey = newIdempotencyKey();

  if (method !== 'GET' && isAdminPwaRuntime() && typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (queueThreshold && !offlineSync) {
      return queueOfflineThreshold({
        variantId: thresholdMatch[1],
        lowStockThreshold: body.lowStockThreshold,
        expectedUpdatedAt: body.expectedUpdatedAt,
        idempotencyKey,
        itemLabel: offlineLabel,
        sku: offlineSku,
      });
    }
    throw new ApiError(0, offlineSync ? 'NETWORK' : 'OFFLINE_READ_ONLY', offlineSync ? 'Connection lost while synchronizing the offline alert.' : 'Offline mode is read-only. Only low-stock alert levels can be saved for automatic sync; reconnect for other changes.', { path });
  }

  if (method === 'GET') {
    const effectiveCacheTtl = isNeverCachePath(path) ? 0 : Math.max(Number(cacheTtl) || 0, defaultCacheTtl(path));
    const key = url.toString();
    const generation = cacheGeneration;
    const now = Date.now();
    const cached = effectiveCacheTtl > 0 ? (memoryGets.get(key) || loadPersistent(key)) : null;
    if (cached && cached.expiresAt > now) return Promise.resolve(cached.data);

    const existing = inflightGets.get(key);
    if (existing) return existing;

    const request = executeRequest(url, path, { method, body, idempotencyKey, retryable: retryable ?? method === 'GET' })
      .then((data) => {
        if (effectiveCacheTtl > 0 && generation === cacheGeneration) {
          const entry = { data, expiresAt: Date.now() + effectiveCacheTtl };
          memoryGets.set(key, entry);
          persistCache(key, entry);
          emitCacheChange();
        }
        // The separate Admin PWA may persist a narrow, account-scoped set of
        // non-personal reads in IndexedDB. The storefront never enters this path.
        if (isAdminPwaRuntime() && isOfflineCacheablePath(path)) {
          const snapshotKey = url.pathname.replace(/^\/api/, '') + url.search;
          void saveOfflineReadSnapshot(snapshotKey, path, data).catch(() => {});
        }
        return data;
      })
      .catch(async (error) => {
        // Offline GET fallback uses only the narrow snapshot allowlist. The only queued
        // mutation is the separately validated inventory-threshold operation below;
        // identity/session, financial and other business writes are never queued.
        if (isAdminPwaRuntime() && error?.code === 'NETWORK' && isOfflineCacheablePath(path)) {
          const snapshotKey = url.pathname.replace(/^\/api/, '') + url.search;
          const snapshot = await loadOfflineReadSnapshot(snapshotKey, path).catch(() => null);
          if (snapshot) return snapshot.data;
        }
        throw error;
      })
      .finally(() => { if (inflightGets.get(key) === request) inflightGets.delete(key); });
    inflightGets.set(key, request);
    return request;
  }

  if (method !== 'GET' && isAdminPwaRuntime() && typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new ApiError(0, 'OFFLINE_READ_ONLY', 'Offline mode is read-only. Reconnect to save changes.', { path });
  }

  const pending = !idempotencyKey && needsIdempotencyKey(method, path)
    ? await pendingIdempotencyKey(path, body)
    : null;
  const effectiveIdempotencyKey = idempotencyKey || pending?.key;
  let result;
  try {
    result = await executeRequest(url, path, {
      method, body, idempotencyKey: effectiveIdempotencyKey,
      retryable: retryable ?? (Boolean(effectiveIdempotencyKey) || method === 'GET'),
    });
  } catch (error) {
    // A network interruption can happen after the server committed the write.
    // Re-queue with the same idempotency key so reconnect replay cannot duplicate it.
    if (queueThreshold && !offlineSync && error?.code === 'NETWORK') {
      return queueOfflineThreshold({
        variantId: thresholdMatch[1],
        lowStockThreshold: body.lowStockThreshold,
        expectedUpdatedAt: body.expectedUpdatedAt,
        idempotencyKey: effectiveIdempotencyKey,
        itemLabel: offlineLabel,
        sku: offlineSku,
      });
    }
    throw error;
  }
  clearPendingIdempotencyKey(pending);
  // Mutations can make cached GET data stale. Keep the UI correct and still fast.
  clearApiCache();
  if (String(path || '').split('?')[0].startsWith('/cms/')) notifyCmsContentChanged();
  return result;
}
