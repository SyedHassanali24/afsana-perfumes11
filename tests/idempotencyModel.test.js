const test = require('node:test');
const assert = require('node:assert/strict');
const { IdempotencyRecord } = require('../database/models/idempotency');

test('idempotency records enforce uniqueness per store, actor, operation and key', () => {
  const indexes = IdempotencyRecord.schema.indexes();
  assert.ok(indexes.some(([keys, options]) =>
    keys.storeId === 1 && keys.actorId === 1 && keys.scope === 1 && keys.key === 1 && options.unique === true
  ));
});

test('idempotency records expire through a TTL index after their expiry timestamp', () => {
  const indexes = IdempotencyRecord.schema.indexes();
  assert.ok(indexes.some(([keys, options]) =>
    keys.expiresAt === 1 && options.expireAfterSeconds === 0
  ));
});

test('idempotency records require actor, scope, key, request hash and expiry', () => {
  const schema = IdempotencyRecord.schema;
  for (const field of ['actorId', 'scope', 'key', 'requestHash', 'expiresAt']) {
    assert.equal(schema.path(field).isRequired, true, field + ' must be required');
  }
});
