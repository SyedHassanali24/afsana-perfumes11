import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG_TTL_MS,
  publicApiCacheKey,
  publicApiCacheTtlMs,
} from './public-api-cache.js';

function request(path, search = '') {
  return new Request(`https://afsanaperfumes.store${path}${search}`, {
    method: 'GET',
    headers: { Origin: 'https://afsanaperfumes.store' },
  });
}

test('caches only the two bounded high-traffic product-list variants', () => {
  assert.ok(publicApiCacheKey(request('/api/products', '?limit=12')));
  assert.ok(publicApiCacheKey(request('/api/products', '?sort=popular&limit=4')));
  assert.equal(publicApiCacheKey(request('/api/products', '?limit=12&category=oud')), null);
  assert.equal(publicApiCacheKey(request('/api/products', '?q=oud&limit=12')), null);
});

test('normalizes the popular products cache key regardless of query parameter order', () => {
  const first = publicApiCacheKey(request('/api/products', '?sort=popular&limit=4'));
  const second = publicApiCacheKey(request('/api/products', '?limit=4&sort=popular'));
  assert.equal(first, second);
});

test('caches public product detail by slug but never admin collection paths', () => {
  assert.ok(publicApiCacheKey(request('/api/products/dragon')));
  assert.equal(publicApiCacheKey(request('/api/products/admin/list')), null);
});

test('preserves the featured-product route cache lifetime', () => {
  const response = new Response('{}', { status: 200, headers: { 'Cache-Control': 'public, max-age=60' } });
  assert.equal(publicApiCacheTtlMs(response, request('/api/products/featured')), 60_000);
});

test('caps cached stock and price payloads to the short catalogue TTL', () => {
  const response = new Response('{}', { status: 200, headers: { 'Cache-Control': 'public, max-age=60' } });
  assert.equal(publicApiCacheTtlMs(response, request('/api/products/dragon')), CATALOG_TTL_MS);
  assert.equal(publicApiCacheTtlMs(response, request('/api/products', '?limit=12')), CATALOG_TTL_MS);
  assert.equal(publicApiCacheTtlMs(response), 60_000);
});
