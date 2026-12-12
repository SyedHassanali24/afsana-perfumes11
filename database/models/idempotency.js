const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId, Mixed } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');

const idempotencyRecordSchema = new Schema({
  scope: { type: String, required: true, trim: true, maxlength: 100 },
  key: { type: String, required: true, trim: true, maxlength: 128 },
  actorId: { type: ObjectId, ref: 'User', required: true },
  requestHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  response: { type: Mixed, default: null },
  completedAt: Date,
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

idempotencyRecordSchema.index({ storeId: 1, actorId: 1, scope: 1, key: 1 }, { unique: true });
idempotencyRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
storeScoped(idempotencyRecordSchema);

module.exports = {
  IdempotencyRecord: m(mongoose, 'IdempotencyRecord', idempotencyRecordSchema),
};
