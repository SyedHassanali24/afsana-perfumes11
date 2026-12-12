const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const records = new Map();

const keyOf = (filter) => [filter.storeId, String(filter.actorId), filter.scope, filter.key].join(':');
const IdempotencyRecord = {
  findOne(filter) {
    return {
      session(session) {
        return { lean: async () => session.records.get(keyOf(filter)) || null };
      },
      lean: async () => records.get(keyOf(filter)) || null,
    };
  },
  async create(rows, { session }) {
    const row = { ...rows[0] };
    const key = keyOf(row);
    if (session.records.has(key)) throw Object.assign(new Error('duplicate'), { code: 11000 });
    row.save = async ({ session: current }) => { current.records.set(key, { ...row }); };
    session.records.set(key, row);
    return [row];
  },
};
const stub = (relativePath, exports) => {
  const filename = require.resolve(path.join(ROOT, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};
stub('database/models/index.js', { IdempotencyRecord });
stub('middleware/errors.js', {
  E: {
    badRequest: (message) => Object.assign(new Error(message), { status: 400 }),
    conflict: (message, details, code) => Object.assign(new Error(message), { status: 409, code }),
  },
});
stub('services/tx.js', {
  withTx: async (fn) => {
    const session = { records: new Map(records) };
    const result = await fn(session);
    records.clear();
    for (const [key, value] of session.records) records.set(key, value);
    return result;
  },
});

const { withIdempotency, validateKey } = require('../services/idempotency');
const actorId = '507f1f77bcf86cd799439011';

test('idempotency keys are required and validated', () => {
  assert.throws(() => validateKey(undefined), /Invalid Idempotency-Key/i);
  assert.equal(validateKey('request-key-001'), 'request-key-001');
  assert.throws(() => validateKey('bad key'), /Invalid Idempotency-Key/i);
});

test('the same key and payload replay the original response without re-running writes', async () => {
  records.clear();
  let writes = 0;
  const input = {
    scope: 'agent-sale:create', key: 'sale-retry-001', actorId,
    payload: { staffId: 'agent-1', body: { amountReceived: 500 } },
  };
  const first = await withIdempotency(input, async () => {
    writes += 1;
    return { sale: { id: 'sale-1', amount: 500 } };
  });
  const second = await withIdempotency(input, async () => {
    writes += 1;
    return { sale: { id: 'sale-2', amount: 500 } };
  });
  assert.deepEqual(second, first);
  assert.equal(writes, 1);
  assert.equal(records.size, 1);
});

test('reusing an idempotency key with a different payload is rejected', async () => {
  records.clear();
  await withIdempotency({
    scope: 'franchise-payment:add', key: 'payment-retry-01', actorId,
    payload: { supplyId: 'supply-1', amount: 200 },
  }, async () => ({ paidAmount: 200 }));
  await assert.rejects(
    () => withIdempotency({
      scope: 'franchise-payment:add', key: 'payment-retry-01', actorId,
      payload: { supplyId: 'supply-1', amount: 500 },
    }, async () => ({ paidAmount: 700 })),
    (error) => error.status === 409 && error.code === 'IDEMPOTENCY_CONFLICT',
  );
});

test('failed business writes roll back the idempotency claim', async () => {
  records.clear();
  await assert.rejects(
    () => withIdempotency({
      scope: 'agent-commission:settle', key: 'settle-retry-01', actorId,
      payload: { staffId: 'agent-1', period: '2026-12' },
    }, async () => { throw new Error('transaction failed'); }),
    /transaction failed/,
  );
  assert.equal(records.size, 0);
});

test('keys are scoped by operation, so different actions cannot replay each other', async () => {
  records.clear();
  const first = await withIdempotency({
    scope: 'agent-sale:create', key: 'same-request-key-01', actorId,
    payload: { amount: 100 },
  }, async () => ({ operation: 'sale' }));
  const second = await withIdempotency({
    scope: 'franchise-payment:add', key: 'same-request-key-01', actorId,
    payload: { amount: 100 },
  }, async () => ({ operation: 'payment' }));
  assert.equal(first.operation, 'sale');
  assert.equal(second.operation, 'payment');
  assert.equal(records.size, 2);
});

test('different staff accounts may independently use the same request key', async () => {
  records.clear();
  const sameKey = 'shared-request-key-01';
  const first = await withIdempotency({
    scope: 'agent-sale:create', key: sameKey, actorId,
    payload: { amount: 100 },
  }, async () => ({ actor: 'first' }));
  const second = await withIdempotency({
    scope: 'agent-sale:create', key: sameKey, actorId: '507f191e810c19729de860ea',
    payload: { amount: 100 },
  }, async () => ({ actor: 'second' }));
  assert.equal(first.actor, 'first');
  assert.equal(second.actor, 'second');
  assert.equal(records.size, 2);
});

test('request fingerprints exclude passwords, OTPs, tokens and authorization secrets', () => {
  const { requestHash } = require('../services/idempotency');
  const first = requestHash(actorId, {
    supplyId: 'supply-1', amount: 100, confirmPassword: 'first-secret',
    nested: { otp: '111111', accessToken: 'token-a', note: 'cash receipt' },
  });
  const second = requestHash(actorId, {
    supplyId: 'supply-1', amount: 100, confirmPassword: 'different-secret',
    nested: { otp: '222222', accessToken: 'token-b', note: 'cash receipt' },
  });
  assert.equal(first, second);
});


test('idempotency rejects missing keys, actors and invalid scopes before executing business writes', async () => {
  records.clear();
  let writes = 0;
  await assert.rejects(
    () => withIdempotency({ scope: 'agent-sale:create', actorId, payload: {} }, async () => {
      writes += 1;
      return {};
    }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    () => withIdempotency({ scope: 'agent-sale:create', key: 'missing-actor-01', payload: {} }, async () => {
      writes += 1;
      return {};
    }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    () => withIdempotency({ scope: ' ', key: 'invalid-scope-001', actorId, payload: {} }, async () => {
      writes += 1;
      return {};
    }),
    (error) => error.status === 400,
  );
  await assert.rejects(
    () => withIdempotency({ scope: 'x'.repeat(101), key: 'long-scope-key-01', actorId, payload: {} }, async () => {
      writes += 1;
      return {};
    }),
    (error) => error.status === 400,
  );
  assert.equal(writes, 0);
  assert.equal(records.size, 0);
});

test('idempotency key length boundaries are enforced', () => {
  assert.equal(validateKey('12345678'), '12345678');
  assert.equal(validateKey('x'.repeat(128)), 'x'.repeat(128));
  assert.throws(() => validateKey('short'), /Invalid Idempotency-Key/i);
  assert.throws(() => validateKey('x'.repeat(129)), /Invalid Idempotency-Key/i);
});
