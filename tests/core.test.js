const test = require('node:test');
const assert = require('node:assert/strict');
const { compile, match, stripPrefix } = require('../middleware/router');
const { resolve, scopeFilter, withinWorkingHours, NONE } = require('../middleware/permissions');
const { redact } = require('../middleware/redact');
const { toResponse, E } = require('../middleware/errors');
const { hit } = require('../middleware/rateLimit');
const { paging, escapeRegex } = require('../middleware/pagination');
const P = require('../services/pricing');
const CMS = require('../services/cmsRules');

const grant = (module, actions, scope) => ({ module, actions, scope: scope || { kind: 'all', values: [] } });

test('router: static admin routes win over :slug, params decoded, prefixes stripped', () => {
  const c = compile([
    { method: 'GET', path: '/admin/list' }, { method: 'GET', path: '/admin/:id' }, { method: 'GET', path: '/:slug' }, { method: 'GET', path: '/' },
  ]);
  assert.equal(match(c, 'GET', '/admin/list').route.path, '/admin/list');
  assert.equal(match(c, 'GET', '/admin/abc123').params.id, 'abc123');
  assert.equal(match(c, 'GET', '/royal-oud').params.slug, 'royal-oud');
  assert.equal(match(c, 'GET', '/').route.path, '/');
  assert.equal(match(c, 'POST', '/royal-oud'), null);
  assert.equal(stripPrefix('/api/products/admin/x', 'products'), '/admin/x');
});

test('permissions: role grants, missing = null, owner unrestricted', () => {
  const role = { grants: [grant('orders', ['view', 'changeStatus'])] };
  const p = resolve({ role, staff: {} });
  assert.ok(p.can('orders', 'view'));
  assert.equal(p.can('orders', 'delete'), null);
  assert.equal(p.can('products', 'view'), null);
  assert.ok(resolve({ role: { isUnrestricted: true }, staff: {} }).can('security', 'edit'));
});

test('permissions: temporary override grants access only inside its window', () => {
  const now = new Date('2026-09-29T10:00:00Z');
  const role = { grants: [] };
  const mk = (startsAt, expiresAt) => ({ overrides: [{ effect: 'allow', grant: grant('finance', ['view']), startsAt, expiresAt }] });
  assert.ok(resolve({ role, staff: mk(new Date('2026-09-29T00:00:00Z'), new Date('2026-09-30T00:00:00Z')), now }).can('finance', 'view'));
  assert.equal(resolve({ role, staff: mk(new Date('2026-09-01T00:00:00Z'), new Date('2026-09-02T00:00:00Z')), now }).can('finance', 'view'), null, 'expired');
  assert.equal(resolve({ role, staff: mk(new Date('2026-10-01T00:00:00Z'), undefined), now }).can('finance', 'view'), null, 'not started');
});

test('permissions: deny override beats role grant; denied fields merged', () => {
  const role = { grants: [grant('products', ['view', 'managePrice'])], deniedFields: ['product.costPrice'] };
  const staff = { overrides: [{ effect: 'deny', grant: grant('products', ['managePrice']) }], deniedFields: ['order.profit'] };
  const p = resolve({ role, staff });
  assert.equal(p.can('products', 'managePrice'), null);
  assert.ok(p.can('products', 'view'));
  assert.deepEqual([...p.deniedFields].sort(), ['order.profit', 'product.costPrice']);
  assert.deepEqual(p.toClient().modules, { products: ['view'] });
});

test('scopeFilter: all / createdByMe / cities / nothing mappable', () => {
  const map = { createdBy: 'createdBy', cities: 'shippingAddress.city' };
  assert.deepEqual(scopeFilter([{ kind: 'all', values: [] }], 'u1', map), {});
  assert.deepEqual(scopeFilter([{ kind: 'createdByMe', values: [] }, { kind: 'cities', values: ['Karachi'] }], 'u1', map),
    { $or: [{ createdBy: 'u1' }, { 'shippingAddress.city': { $in: ['Karachi'] } }] });
  assert.deepEqual(scopeFilter([{ kind: 'categories', values: ['x'] }], 'u1', map), NONE, 'unmappable scope must fail closed');
  assert.deepEqual(scopeFilter(null, 'u1', map), NONE);
});

test('working hours honour timezone and days', () => {
  const wh = { enabled: true, days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', timezone: 'Asia/Karachi' };
  assert.equal(withinWorkingHours(wh, new Date('2026-09-29T05:00:00Z')), true);   // Tue 10:00 PKT
  assert.equal(withinWorkingHours(wh, new Date('2026-09-29T14:00:00Z')), false);  // Tue 19:00 PKT
  assert.equal(withinWorkingHours(wh, new Date('2026-09-27T05:00:00Z')), false);  // Sunday
  assert.equal(withinWorkingHours({ enabled: false }, new Date()), true);
});

test('redact strips restricted fields deeply without mutating input', () => {
  const data = { product: { name: 'A' }, variants: [{ price: 1, costPrice: 5 }], order: { internalNotes: ['x'], shippingAddress: { phone: '1', city: 'K' } } };
  const out = redact(data, new Set(['product.costPrice', 'order.internalNotes', 'customer.phone']));
  assert.equal(out.variants[0].costPrice, undefined);
  assert.equal(out.variants[0].price, 1);
  assert.equal(out.order.shippingAddress.phone, undefined);
  assert.equal(out.order.shippingAddress.city, 'K');
  assert.equal(data.variants[0].costPrice, 5, 'input untouched');
});

test('errors: safe messages, no internals leaked', () => {
  const orig = console.error; console.error = () => {};
  const r = toResponse(new Error('MongoServerError: connection string mongodb+srv://user:pass@x'));
  console.error = orig;
  assert.equal(r.status, 500);
  assert.equal(r.body.error.message, 'Something went wrong. Please try again.');
  assert.equal(JSON.stringify(r.body).includes('mongodb'), false);
  assert.equal(toResponse({ code: 11000 }).status, 409);
  assert.equal(toResponse({ name: 'CastError' }).status, 400);
  assert.equal(toResponse({ name: 'ZodError', issues: [{ path: ['a', 'b'], message: 'bad' }] }).body.error.details[0].path, 'a.b');
  assert.equal(toResponse(E.conflict('x', undefined, 'OUT_OF_STOCK')).body.error.code, 'OUT_OF_STOCK');
});

test('rate limiter blocks after limit and recovers after window', async () => {
  const t = 1000;
  assert.equal(await hit('k', 2, 1000, t), true); assert.equal(await hit('k', 2, 1000, t), true); assert.equal(await hit('k', 2, 1000, t), false);
  assert.equal(await hit('k', 2, 1000, t + 1500), true);
});

test('pagination clamps and regex escaping', () => {
  assert.deepEqual(paging({ page: '0', limit: '9999' }), { page: 1, limit: 100, skip: 0 });
  assert.deepEqual(paging({ page: '3', limit: '10' }), { page: 3, limit: 10, skip: 20 });
  assert.equal(new RegExp(escapeRegex('a.b(c)')).test('a.b(c)'), true);
  assert.equal(new RegExp(escapeRegex('a.b')).test('axb'), false);
});

test('pricing: effective price, shipping, coupons', () => {
  assert.equal(P.effectivePrice({ price: 3000, salePrice: 2500 }), 2500);
  assert.equal(P.effectivePrice({ price: 3000, salePrice: 3500 }), 3000, 'sale >= price ignored');
  assert.equal(P.calcShipping(4999), 250); assert.equal(P.calcShipping(5000), 0);
  // spec example: AFSANA10 = 10%, min order 2000, max discount 500
  const coupon = { code: 'AFSANA10', type: 'percentage', value: 10, minOrder: 2000, maxDiscount: 500, usageLimit: 500, usedCount: 0, perCustomerLimit: 1, isActive: true };
  const lines = [{ productId: 'p', categoryId: 'c', lineTotal: 8000 }];
  P.validateCoupon(coupon, { subtotal: 8000, customerId: 'c1', customerUses: 0 });
  assert.equal(P.calcDiscount(coupon, lines, 0).discount, 500, 'capped at max discount');
  assert.equal(P.calcDiscount(coupon, [{ productId: 'p', categoryId: 'c', lineTotal: 3000 }], 0).discount, 300);
  assert.throws(() => P.validateCoupon(coupon, { subtotal: 1500 }), /Minimum order/);
  assert.throws(() => P.validateCoupon({ ...coupon, usedCount: 500 }, { subtotal: 3000 }), /usage limit/);
  assert.throws(() => P.validateCoupon(coupon, { subtotal: 3000, customerId: 'c1', customerUses: 1 }), /already used/);
  assert.throws(() => P.validateCoupon({ ...coupon, expiresAt: new Date('2020-01-01') }, { subtotal: 3000 }), /expired/);
  assert.equal(P.calcDiscount({ type: 'free_shipping' }, lines, 250).shippingDiscount, 250);
  assert.throws(() => P.calcDiscount({ type: 'fixed', value: 100, productIds: ['other'] }, lines, 0), /does not apply/);
});


test('CMS: AI Scent Concierge section exposed by the builder is accepted by the backend', () => {
  const errors = CMS.crossFieldErrors('homepage', {
    type: 'ai_concierge', title: '', config: {}, sortOrder: 0, isEnabled: true,
  });
  assert.deepEqual(errors, []);
});

test('public API cache: only approved public GET routes are cacheable and origins are isolated', async () => {
  const PublicApiCache = await import('../cloudflare/public-api-cache.js');
  const shopRequest = new Request('https://afsanaperfumes.store/api/cms/public');
  const wwwRequest = new Request('https://afsanaperfumes.store/api/cms/public', { headers: { Origin: 'https://www.afsanaperfumes.store' } });
  const untrustedOriginRequest = new Request('https://afsanaperfumes.store/api/cms/public', { headers: { Origin: 'https://untrusted.example' } });
  const queryVariantRequest = new Request('https://afsanaperfumes.store/api/cms/public?cacheBust=arbitrary');
  const settingsRequest = new Request('https://afsanaperfumes.store/api/settings/public');
  const productListRequest = new Request('https://afsanaperfumes.store/api/products?sort=popular');
  const postRequest = new Request('https://afsanaperfumes.store/api/cms/public', { method: 'POST' });

  assert.ok(PublicApiCache.publicApiCacheKey(shopRequest));
  assert.notEqual(PublicApiCache.publicApiCacheKey(shopRequest), PublicApiCache.publicApiCacheKey(wwwRequest));
  assert.equal(PublicApiCache.publicApiCacheKey(shopRequest), PublicApiCache.publicApiCacheKey(untrustedOriginRequest), 'untrusted origins do not create cache variants');
  assert.equal(PublicApiCache.publicApiCacheKey(shopRequest), PublicApiCache.publicApiCacheKey(queryVariantRequest), 'ignored query strings do not create cache variants');
  assert.ok(PublicApiCache.publicApiCacheKey(settingsRequest));
  assert.equal(PublicApiCache.publicApiCacheKey(productListRequest), null, 'live product lists are never cached here');
  assert.equal(PublicApiCache.publicApiCacheKey(postRequest), null, 'mutations are never cached');

  assert.equal(PublicApiCache.publicApiCacheable(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=60' } })), true);
  assert.equal(PublicApiCache.publicApiCacheTtlMs(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=120' } })), 120000, 'a 120-second public max-age is respected');
  assert.equal(PublicApiCache.publicApiCacheTtlMs(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=60' } })), 60000, 'featured max-age is respected');
  assert.equal(PublicApiCache.publicApiCacheTtlMs(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=300' } })), 300000, 'a 300-second public max-age is respected up to the internal cap');
  assert.equal(PublicApiCache.publicApiCacheTtlMs(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=900' } })), 300000, 'internal TTL caps longer public freshness');
  assert.equal(PublicApiCache.publicApiCacheable(new Response('{}', { headers: { 'Cache-Control': 'private, max-age=60' } })), false);
  assert.equal(PublicApiCache.publicApiCacheable(new Response('{}', { headers: { 'Cache-Control': 'public, no-store, max-age=60' } })), false);
  assert.equal(PublicApiCache.publicApiCacheable(new Response('{}', { headers: { 'Cache-Control': 'public, max-age=60', 'Set-Cookie': 'session=secret' } })), false);
});

test('public API cache: persists small responses, expires, and clears only its own keys', async () => {
  const PublicApiCache = await import('../cloudflare/public-api-cache.js');
  const rows = new Map();
  const storage = {
    get: async (key) => rows.get(key),
    put: async (key, value) => { rows.set(key, value); },
    delete: async (key) => rows.delete(key),
    list: async ({ prefix }) => new Map([...rows.entries()].filter(([key]) => key.startsWith(prefix))),
  };
  const request = new Request('https://afsanaperfumes.store/api/products/featured');
  const response = new Response(JSON.stringify({ success: true, product: { name: 'Dastan' } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, stale-while-revalidate=60' },
  });

  assert.equal(await PublicApiCache.writePublicApiCache(storage, request, response, 1000), true);
  const cacheKey = PublicApiCache.publicApiCacheKey(request);
  assert.equal(rows.get(cacheKey).createdAt, 1000);
  assert.equal(rows.get(cacheKey).expiresAt, 61000, 'internal cache never exceeds the response max-age');
  const hit = await PublicApiCache.readPublicApiCache(storage, request, 2000);
  assert.deepEqual(await hit.json(), { success: true, product: { name: 'Dastan' } });
  assert.equal(hit.headers.get('Cache-Control'), 'public, max-age=59, stale-while-revalidate=59', 'cache-hit headers report remaining freshness');
  const agedHit = await PublicApiCache.readPublicApiCache(storage, request, 51000);
  assert.equal(agedHit.headers.get('Cache-Control'), 'public, max-age=10, stale-while-revalidate=10', 'stale window is reduced by cache age');
  assert.equal(await PublicApiCache.readPublicApiCache(storage, request, 302000), null, 'expired response is deleted');

  await storage.put('unrelated:keep', { value: true });
  const inFlightEpoch = await PublicApiCache.getPublicApiCacheEpoch(storage);
  assert.equal(await PublicApiCache.writePublicApiCache(storage, request, response, 400000, inFlightEpoch), true);
  assert.equal(await PublicApiCache.clearPublicApiCache(storage), 1);
  assert.equal(rows.has('unrelated:keep'), true, 'invalidation leaves unrelated Durable Object data alone');
  assert.equal(await PublicApiCache.readPublicApiCache(storage, request, 400001), null);

  // An earlier GET that completes after a purge cannot recreate a stale cache entry.
  assert.equal(await PublicApiCache.writePublicApiCache(storage, request, response, 400002, inFlightEpoch), false);
  assert.equal([...rows.keys()].some((key) => key.startsWith(PublicApiCache.PREFIX) && key !== PublicApiCache.EPOCH_KEY), false, 'no old in-flight cache entry is written after clear');
});
