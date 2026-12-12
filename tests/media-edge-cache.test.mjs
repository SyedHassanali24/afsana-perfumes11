import test from 'node:test';
import assert from 'node:assert/strict';
import { isCacheableMediaRequest, mediaCacheKeyUrl, makeCacheableMediaResponse } from '../cloudflare/media-edge-cache.js';

const imageId = '6b0177588bf8c4ed76e7eb0a';

test('only GET requests for exact immutable media IDs are edge-cache candidates', () => {
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/' + imageId)), true);
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/' + imageId + '?v=1')), true);
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/video/' + imageId)), false);
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/not-an-id')), false);
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/' + imageId, { method: 'HEAD' })), false);
  assert.equal(isCacheableMediaRequest(new Request('https://afsanaperfumes.store/api/media/' + imageId, { method: 'POST' })), false);
});

test('media edge cache keys ignore arbitrary query-string variants', () => {
  assert.equal(
    mediaCacheKeyUrl('https://afsanaperfumes.store', '/api/media/' + imageId + '?tracking=1'),
    'https://afsanaperfumes.store/api/media/' + imageId
  );
});

test('cacheable media response keeps image headers but not caller-specific CORS headers', () => {
  const response = new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': '3',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Access-Control-Allow-Origin': 'https://afsanaperfumes.store',
      'Access-Control-Allow-Credentials': 'true',
      'Vary': 'Origin',
    },
  });
  const cached = makeCacheableMediaResponse(response);
  assert.ok(cached);
  assert.equal(cached.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(cached.headers.get('Content-Length'), '3');
  assert.equal(cached.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(cached.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(cached.headers.get('Vary'), null);
});

test('does not cache errors, non-image responses, private or mutable responses', () => {
  assert.equal(makeCacheableMediaResponse(new Response('missing', { status: 404 })), null);
  assert.equal(makeCacheableMediaResponse(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60, immutable' } })), null);
  assert.equal(makeCacheableMediaResponse(new Response('private', { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } })), null);
  assert.equal(makeCacheableMediaResponse(new Response('mutable', { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=60' } })), null);
  assert.equal(makeCacheableMediaResponse(new Response('cookie', { status: 200, headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'Set-Cookie': 'x=y' } })), null);
});
