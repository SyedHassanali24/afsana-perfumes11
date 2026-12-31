// First-party, anonymous storefront analytics. No customer identity, IP address, or GPS is stored.
let activeSession = null;
let pendingAnalyticsEvents = [];
let analyticsFlushTimer = null;
let analyticsFlushListenersInstalled = false;
const ANALYTICS_BATCH_SIZE = 10;
const ANALYTICS_BATCH_DELAY_MS = 4000;

function postAnalyticsBatch(events) {
  if (!events.length) return;
  try {
    fetch('/api/analytics/events', {
      method: 'POST',
      credentials: 'omit',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'afsana' },
      body: JSON.stringify({ events }),
    }).catch(() => {});
  } catch {
    // Optional analytics must never interrupt shopping or checkout.
  }
}

export function flushAnalyticsEvents() {
  if (typeof window === 'undefined') return;
  if (analyticsFlushTimer !== null) {
    window.clearTimeout(analyticsFlushTimer);
    analyticsFlushTimer = null;
  }
  while (pendingAnalyticsEvents.length) {
    postAnalyticsBatch(pendingAnalyticsEvents.splice(0, ANALYTICS_BATCH_SIZE));
  }
}

function ensureAnalyticsFlushListeners() {
  if (analyticsFlushListenersInstalled || typeof window === 'undefined') return;
  analyticsFlushListenersInstalled = true;
  window.addEventListener('pagehide', flushAnalyticsEvents);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushAnalyticsEvents();
    });
  }
}

function queueAnalyticsEvent(payload) {
  pendingAnalyticsEvents.push(payload);
  if (pendingAnalyticsEvents.length >= ANALYTICS_BATCH_SIZE) {
    flushAnalyticsEvents();
    return;
  }
  if (analyticsFlushTimer === null) {
    analyticsFlushTimer = window.setTimeout(flushAnalyticsEvents, ANALYTICS_BATCH_DELAY_MS);
  }
}

let lastTrackedLocation = '';
let fallbackIdentity = null;
const REF_KEY = 'afsana_referral_code_v1';
const SESSION_KEY = 'afsana_traffic_session_v1';
const VISITOR_KEY = 'afsana_traffic_visitor_v1';
const NEW_VISITOR_KEY = 'afsana_traffic_new_visitor_v1';
const ATTRIBUTION_KEY = 'afsana_traffic_attribution_v1';

function createRef(prefix) {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('');
  } catch {
    return prefix + '-' + Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
  }
}
function getIdentity() {
  if (fallbackIdentity) return fallbackIdentity;
  let visitorRef = '';
  let sessionRef = '';
  let isNewVisitor = false;
  try {
    visitorRef = localStorage.getItem(VISITOR_KEY) || '';
    if (!visitorRef) {
      visitorRef = createRef('visitor');
      localStorage.setItem(VISITOR_KEY, visitorRef);
      isNewVisitor = true;
    }
  } catch {
    visitorRef = createRef('visitor');
    isNewVisitor = true;
  }
  try {
    sessionRef = sessionStorage.getItem(SESSION_KEY) || '';
    if (!sessionRef) {
      sessionRef = createRef('session');
      sessionStorage.setItem(SESSION_KEY, sessionRef);
      sessionStorage.setItem(NEW_VISITOR_KEY, isNewVisitor ? '1' : '0');
    }
    isNewVisitor = sessionStorage.getItem(NEW_VISITOR_KEY) === '1';
  } catch {
    sessionRef = sessionRef || createRef('session');
  }
  fallbackIdentity = { visitorRef, sessionRef, isNewVisitor };
  return fallbackIdentity;
}
function getStoredReferral() {
  try { return String(sessionStorage.getItem(REF_KEY) || '').toUpperCase(); } catch { return ''; }
}
function rememberReferral(search = '') {
  const candidate = String(new URLSearchParams(search || '').get('ref') || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{2,29}$/.test(candidate)) return getStoredReferral();
  try { if (!sessionStorage.getItem(REF_KEY)) sessionStorage.setItem(REF_KEY, candidate); } catch { /* optional attribution */ }
  return getStoredReferral() || candidate;
}
function hostOnly(value) {
  try { return value ? new URL(value).hostname.toLowerCase() : ''; } catch { return ''; }
}
function safePath(value) {
  const raw = String(value || '/').split(/[?#]/, 1)[0];
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw.slice(0, 220);
}
function currentAttribution(search = window.location.search) {
  const params = new URLSearchParams(search || '');
  return {
    utmSource: params.get('utm_source') || '',
    utmMedium: params.get('utm_medium') || '',
    utmCampaign: params.get('utm_campaign') || '',
    referrerHost: hostOnly(document.referrer),
    affiliateCode: rememberReferral(search),
  };
}
function readSessionAttribution(identity) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(ATTRIBUTION_KEY) || 'null');
    if (saved && saved.sessionRef === identity.sessionRef && saved.landingPath) return { ...identity, ...saved };
  } catch { /* session storage can be unavailable in private browsing */ }
  return null;
}
function createSessionAttribution(identity, pathname, search) {
  const saved = readSessionAttribution(identity);
  if (saved) return saved;
  const created = {
    ...identity,
    landingPath: safePath(pathname),
    ...currentAttribution(search),
  };
  try {
    sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(created));
  } catch { /* attribution remains available in memory for this page */ }
  return created;
}
function isAdminRoute() {
  return typeof window !== 'undefined' && (window.location.pathname === '/admin' || window.location.pathname.startsWith('/admin/'));
}
export function sendAnalyticsEvent(event, extra = {}) {
  if (typeof window === 'undefined' || isAdminRoute()) return;
  const identity = getIdentity();
  if (!activeSession || activeSession.sessionRef !== identity.sessionRef) {
    activeSession = createSessionAttribution(identity, window.location.pathname, window.location.search);
  }
  const base = activeSession;
  const payload = {
    event,
    sessionRef: identity.sessionRef,
    visitorRef: identity.visitorRef,
    isNewVisitor: identity.isNewVisitor,
    landingPath: base.landingPath,
    path: safePath(window.location.pathname),
    utmSource: base.utmSource || '',
    utmMedium: base.utmMedium || '',
    utmCampaign: base.utmCampaign || '',
    referrerHost: base.referrerHost || '',
    affiliateCode: base.affiliateCode || '',
    ...extra,
  };
  ensureAnalyticsFlushListeners();
  queueAnalyticsEvent(payload);
}
export function trackStorefrontPageView(pathname, search = '') {
  if (typeof window === 'undefined' || isAdminRoute()) return;
  const path = safePath(pathname);
  const locationKey = path + String(search || '');
  if (locationKey === lastTrackedLocation) return;
  lastTrackedLocation = locationKey;
  const identity = getIdentity();
  if (!activeSession || activeSession.sessionRef !== identity.sessionRef) {
    activeSession = createSessionAttribution(identity, path, search);
  }
  sendAnalyticsEvent('page_view', { path, landingPath: activeSession.landingPath });
}
export function trackStorefrontEngagement(activeSeconds = 30) {
  const seconds = Math.max(0, Math.min(60, Math.round(Number(activeSeconds) || 0)));
  if (seconds > 0) {
    sendAnalyticsEvent('engagement', { activeSeconds: seconds });
  } else if (seconds === 0) {
    sendAnalyticsEvent('heartbeat');
  }
}
export function getReferralCode() { return getStoredReferral(); }
