const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const agentCommissionRuleSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  staffId: { type: ObjectId, ref: 'Staff', default: null, index: true }, // null = default rule for every agent
  basis: { type: String, enum: ['revenue', 'profit'], required: true, default: 'revenue' },
  ratePercent: { type: Number, min: 0, max: 100, required: true, default: 0 },
  fixedPerSale: { type: Number, min: 0, max: 10000000, default: 0 },
  minSaleAmount: { type: Number, min: 0, max: 100000000, default: 0 },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
agentCommissionRuleSchema.index({ storeId: 1, staffId: 1, isActive: 1, updatedAt: -1 });
storeScoped(agentCommissionRuleSchema);
agentCommissionRuleSchema.index({ storeId: 1, staffId: 1 }, { unique: true, partialFilterExpression: { isActive: true } });


const agentProductProfitRuleSchema = new Schema({
  ruleKey: { type: String, required: true, trim: true, maxlength: 140 },
  scope: { type: String, enum: ['bottle_default', 'testerbox_default', 'item'], required: true },
  itemKey: { type: String, trim: true, maxlength: 100, default: '' },
  kind: { type: String, enum: ['product', 'testerbox', 'other', 'bag', 'box', 'accessory'], required: true },
  label: { type: String, required: true, trim: true, maxlength: 160 },
  unitProfit: { type: Number, required: true, min: 0, max: 10000000 },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
agentProductProfitRuleSchema.index({ storeId: 1, ruleKey: 1 }, { unique: true });
agentProductProfitRuleSchema.index({ storeId: 1, isActive: 1, scope: 1 });
storeScoped(agentProductProfitRuleSchema);

const agentCommissionEntrySchema = new Schema({
  saleId: { type: ObjectId, ref: 'AgentSale', required: true },
  saleNumber: { type: String, required: true, trim: true, maxlength: 40 },
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  ruleId: { type: ObjectId, ref: 'AgentCommissionRule', required: true },
  ruleName: { type: String, required: true, trim: true, maxlength: 100 },
  basis: { type: String, enum: ['revenue', 'profit'], required: true },
  baseAmount: { type: Number, min: 0, required: true },
  ratePercent: { type: Number, min: 0, max: 100, required: true },
  percentageAmount: { type: Number, min: 0, required: true },
  fixedAmount: { type: Number, min: 0, required: true },
  amount: { type: Number, min: 0, required: true },
  period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  saleAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ['Pending', 'Settled', 'Voided'], default: 'Pending', index: true },
  settlementId: { type: ObjectId, ref: 'AgentCommissionSettlement' },
}, { timestamps: true });
agentCommissionEntrySchema.index({ storeId: 1, saleId: 1 }, { unique: true });
agentCommissionEntrySchema.index({ storeId: 1, staffId: 1, period: 1, status: 1 });
storeScoped(agentCommissionEntrySchema);

const agentCommissionSettlementSchema = new Schema({
  settlementNumber: { type: String, required: true, unique: true },
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  entryIds: [{ type: ObjectId, ref: 'AgentCommissionEntry', required: true }],
  entryCount: { type: Number, min: 1, required: true },
  amount: { type: Number, min: 0, required: true },
  method: { type: String, enum: ['Cash', 'Bank Transfer', 'Other'], required: true, default: 'Cash' },
  reference: { type: String, trim: true, maxlength: 100 },
  note: { type: String, trim: true, maxlength: 500 },
  settledBy: { type: ObjectId, ref: 'User', required: true },
  settledAt: { type: Date, default: Date.now, required: true },
}, { timestamps: true });
agentCommissionSettlementSchema.index({ storeId: 1, staffId: 1, period: 1, settledAt: -1 });
storeScoped(agentCommissionSettlementSchema);

module.exports = {
  AgentCommissionRule: model('AgentCommissionRule', agentCommissionRuleSchema),
  AgentProductProfitRule: model('AgentProductProfitRule', agentProductProfitRuleSchema),
  AgentCommissionEntry: model('AgentCommissionEntry', agentCommissionEntrySchema),
  AgentCommissionSettlement: model('AgentCommissionSettlement', agentCommissionSettlementSchema),
};
