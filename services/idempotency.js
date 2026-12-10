const crypto = require('crypto');
const { IdempotencyRecord } = require('../database/models');
const { E } = require('../middleware/errors');
const { withTx } = require('./tx');

function stableValue(value) {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value.toHexString === 'function') return value.toHexString();
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((out, key) => {
      // Never persist even a one-way fingerprint of credentials. Re-auth is
      // evaluated independently on each HTTP request before reaching the handler.
      if (!/(password|token|secret|otp|authorization)/i.test(key) && value[key] !== undefined) {
        out[key] = stableValue(value[key]);
      }
      return out;
    }, {});
  }
  return value;
}

function requestHash(actorId, payload) {
  return crypto.createHash('sha256')
    .update(JSON.stringify({ actorId: String(actorId), payload: stableValue(payload) }))
    .digest('hex');
}

function validateKey(value) {
  const key = String(value || '').trim();
  if (key && !/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
    throw E.badRequest('Invalid Idempotency-Key.');
  }
  return key;
}

function replay(record, hash) {
  if (record.requestHash !== hash) {
    throw E.conflict('This Idempotency-Key was already used for a different request.', undefined, 'IDEMPOTENCY_CONFLICT');
  }
  if (!record.completedAt || record.response === null || record.response === undefined) {
    throw E.conflict('This request is still being finalized. Retry with the same Idempotency-Key.', undefined, 'IDEMPOTENCY_IN_PROGRESS');
  }
  return record.response;
}

/**
 * Atomically persists a request claim and its response in the same transaction
 * as the business operation. A duplicate concurrent insert waits for the first
 * transaction and then replays its committed result; failed operations roll
 * back the claim together with all business writes.
 */
async function withIdempotency({ scope, key, actorId, storeId = 'main', payload }, execute) {
  const normalizedKey = validateKey(key);
  if (!normalizedKey) return withTx(execute);
  if (!actorId) throw E.badRequest('An authenticated actor is required for this request.');

  const normalizedScope = String(scope || '').trim();
  if (!normalizedScope || normalizedScope.length > 100) throw E.badRequest('Invalid idempotency scope.');
  const hash = requestHash(actorId, payload);

  try {
    return await withTx(async (session) => {
      const filter = { storeId, actorId, scope: normalizedScope, key: normalizedKey };
      const existing = await IdempotencyRecord.findOne(filter).session(session).lean();
      if (existing) return replay(existing, hash);

      const [record] = await IdempotencyRecord.create([{
        storeId,
        scope: normalizedScope,
        key: normalizedKey,
        actorId,
        requestHash: hash,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      }], { session });

      const response = await execute(session);
      record.response = response;
      record.completedAt = new Date();
      await record.save({ session });
      return response;
    });
  } catch (error) {
    if (error && error.code === 11000) {
      const existing = await IdempotencyRecord.findOne({
        storeId, actorId, scope: normalizedScope, key: normalizedKey,
      }).lean();
      if (existing) return replay(existing, hash);
    }
    throw error;
  }
}

module.exports = { withIdempotency, requestHash, validateKey };
