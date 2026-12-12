const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const periodSnapshotSchema = new Schema({
  directSalesCount: { type: Number, min: 0, default: 0 },
  directSalesRevenue: { type: Number, min: 0, default: 0 },
  franchiseSupplyCount: { type: Number, min: 0, default: 0 },
  franchiseSupplyRevenue: { type: Number, min: 0, default: 0 },
  commissionEntryCount: { type: Number, min: 0, default: 0 },
  settledCommissionCount: { type: Number, min: 0, default: 0 },
  settledCommissionAmount: { type: Number, min: 0, default: 0 },
  totalRevenue: { type: Number, min: 0, default: 0 },
}, { _id: false });

const agentOperationsPeriodSchema = new Schema({
  period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open', required: true, index: true },
  activityVersion: { type: Number, min: 0, default: 0 },
  snapshot: { type: periodSnapshotSchema, default: () => ({}) },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  closedBy: { type: ObjectId, ref: 'User' },
  closedAt: { type: Date },
}, { timestamps: true });
agentOperationsPeriodSchema.index({ storeId: 1, period: 1 }, { unique: true });
agentOperationsPeriodSchema.index({ storeId: 1, status: 1, closedAt: -1 });
storeScoped(agentOperationsPeriodSchema);

module.exports = {
  AgentOperationsPeriod: model('AgentOperationsPeriod', agentOperationsPeriodSchema),
};
