import test from 'node:test';
import assert from 'node:assert/strict';
import { responseFromCloudflare } from '../cloudflare/api-router.js';

test('base64 image responses expose the decoded byte length', async () => {
  const bytes = new Uint8Array([0, 1, 2, 3, 255]);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const body = btoa(binary);
  const response = responseFromCloudflare({
    statusCode: 200,
    isBase64Encoded: true,
    body,
    headers: { 'Content-Type': 'image/jpeg', 'Content-Length': '999999' },
  });
  assert.equal(response.headers.get('content-length'), String(bytes.byteLength));
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
});
