const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('high-value Employee Operations mutations automatically use a stable idempotency key', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/services/api.js'), 'utf8');
  for (const route of [
    "clean === '/agent-operations/sales'",
    "clean === '/agent-operations/transfers'",
    "clean === '/agent-operations/franchise-supplies'",
    "franchise-supplies\\/[^/]+\\/payments",
    "clean === '/agent-commissions/settlements'",
    "/^\\\\/employee-payroll\\\\/runs\\\\/[^/]+\\\\/payments$/.test(clean)",
  ]) assert.ok(source.includes(route), 'missing idempotency route matcher: ' + route);
  assert.match(source, /sessionStorage\.setItem\(storageKey, JSON\.stringify\(\{ signature, key \}\)\)/);
  assert.match(source, /retryable: retryable \?\? \(Boolean\(effectiveIdempotencyKey\) \|\| method === 'GET'\)/);
  assert.match(source, /clearPendingIdempotencyKey\(pending\)/);
});

test('API CORS allows the idempotency header used by checkout and employee writes', () => {
  const source = fs.readFileSync(path.join(__dirname, '../middleware/withApi.js'), 'utf8');
  assert.match(source, /Access-Control-Allow-Headers': 'Content-Type, X-Requested-With, Idempotency-Key'/);
});
