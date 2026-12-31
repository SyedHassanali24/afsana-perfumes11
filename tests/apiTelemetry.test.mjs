import test from 'node:test';
import assert from 'node:assert/strict';
import { safeApiPath, shouldCaptureApiError } from '../src/services/apiTelemetry.js';

test('does not count the expected signed-out customer session probe as an API failure', () => {
  assert.equal(shouldCaptureApiError('/account/me', 401), false);
  assert.equal(shouldCaptureApiError('/account/me?from=header', 401), false);
});

test('keeps real account failures and unrelated authorization failures visible', () => {
  assert.equal(shouldCaptureApiError('/account/me', 503), true);
  assert.equal(shouldCaptureApiError('/account/orders', 401), true);
  assert.equal(shouldCaptureApiError('/products', 401), true);
  assert.equal(shouldCaptureApiError('/privilege/activate/request', 401), true);
});

test('does not recursively record analytics API failures', () => {
  assert.equal(shouldCaptureApiError('/analytics/events', 500), false);
});

test('records useful API route context without query strings or personal identifiers', () => {
  assert.equal(safeApiPath('/products/busy-man?preview=1'), '/products/:slug');
  assert.equal(safeApiPath('/account/orders/AFS-000010?phone=03300000000'), '/account/orders/:ref');
  assert.equal(safeApiPath('/orders/track/AFS-000010'), '/orders/track/:ref');
  assert.equal(safeApiPath('/staff/507f1f77bcf86cd799439011'), '/staff/:id');
  assert.equal(safeApiPath('/staff/12345'), '/staff/:id');
  assert.equal(safeApiPath('/account/forgot-password/person@example.com'), '/account/forgot-password/:value');
});

test('keeps product and customer API routes safe when attached to rejected API errors', () => {
  assert.equal(safeApiPath('/products/dragon?utm_source=campaign'), '/products/:slug');
  assert.equal(safeApiPath('/account/orders/AFS-000015?email=buyer@example.com'), '/account/orders/:ref');
  assert.equal(safeApiPath('/orders/track/AFS-000015?phone=03001234567'), '/orders/track/:ref');
});
