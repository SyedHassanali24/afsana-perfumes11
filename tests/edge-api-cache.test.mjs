import test from 'node:test';
import assert from 'node:assert/strict';
import { publicApiEdgeCacheKey, makeCacheablePublicApiResponse, EDGE_PUBLIC_API_TTL_MS } from '../cloudflare/edge-api-cache.js';

const origin = 'https://afsanaperfumes.store';

test('edge cache is restricted to existing explicit public API cache keys', () => {
  assert.ok(publicApiEdgeCacheKey(new Request(origin + '/api/products/busy-man'), origin));
  assert.ok(publicApiEdgeCacheKey(new Request(origin + '/api/cms/public'), origin));
  assert.equal(publicApiEdgeCacheKey(new Request(origin + '/api/orders/admin/list'), origin), null);
  assert.equal(publicApiEdgeCacheKey(new Request(origin + '/api/products?limit=200'), origin), null);
});

test('public API edge responses have a ten-second maximum TTL and per-request CORS', () => {
  const request = new Request(origin + '/api/products/busy-man');
  const response = new Response('{"success":true}', {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=60',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Vary': 'Origin',
    },
  });
  const cached = makeCacheablePublicApiResponse(response, request);
  assert.ok(cached);
  assert.equal(cached.headers.get('Cache-Control'), 'public, max-age=10');
  assert.equal(cached.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(cached.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(cached.headers.get('Vary'), null);
  assert.equal(EDGE_PUBLIC_API_TTL_MS, 10_000);
});

test('does not cache private, unsuccessful, cookie-bearing or non-public API responses', () => {
  const request = new Request(origin + '/api/products/busy-man');
  assert.equal(makeCacheablePublicApiResponse(new Response('not found', { status: 404, headers: { 'Cache-Control': 'public, max-age=30' } }), request), null);
  assert.equal(makeCacheablePublicApiResponse(new Response('private', { status: 200, headers: { 'Cache-Control': 'private, no-store' } }), request), null);
  assert.equal(makeCacheablePublicApiResponse(new Response('cookie', { status: 200, headers: { 'Cache-Control': 'public, max-age=30', 'Set-Cookie': 'session=x' } }), request), null);
  assert.equal(makeCacheablePublicApiResponse(new Response('uncached', { status: 200 }), request), null);
});
