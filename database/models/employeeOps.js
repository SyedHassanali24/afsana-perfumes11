const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, softDelete, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const stockLineSchema = new Schema({
  itemKey: { type: String, required: true, trim: true, maxlength: 100 },
  kind: { type: String, enum: ['product', 'bag', 'box', 'accessory', 'testerbox', 'other'], required: true },
  variantId: { type: ObjectId, ref: 'ProductVariant' },
  productId: { type: ObjectId, ref: 'Product' },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  sku: { type: String, trim: true, maxlength: 60 },
  image: { type: String, maxlength: 500 },
  quantity: { type: Number, required: true, min: 1, max: 10000 },
  unitCost: { type: Number, min: 0, default: 0 },
  unitPrice: { type: Number, min: 0, default: 0 },
  lineCost: { type: Number, min: 0, default: 0 },
  lineTotal: { type: Number, min: 0, default: 0 },
  lineProfit: { type: Number, default: 0 },
  staffProfitUnit: { type: Number, min: 0, default: null },
  staffProfit: { type: Number, min: 0, default: null },
}, { _id: false });

const agentStockSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  itemKey: { type: String, required: true, trim: true, maxlength: 100 },
  kind: { type: String, enum: ['product', 'bag', 'box', 'accessory', 'testerbox', 'other'], required: true },
  variantId: { type: ObjectId, ref: 'ProductVariant' },
  productId: { type: ObjectId, ref: 'Product' },
  name: { type: String, required: true, trim: true, maxlength: 160 },
  sku: { type: String, trim: true, maxlength: 60 },
  image: { type: String, maxlength: 500 },
  unitCost: { type: Number, min: 0, default: 0 }, // weighted-average acquisition cost; each movement keeps its own cost snapshot
  quantity: { type: Number, min: 0, default: 0 },
  reserved: { type: Number, min: 0, default: 0 }, // units held by unaccepted transfers
  lowStockThreshold: { type: Number, min: 0, default: 1 },
  lastMovementAt: Date,
}, { timestamps: true });
agentStockSchema.index({ storeId: 1, staffId: 1, itemKey: 1 }, { unique: true });
agentStockSchema.index({ storeId: 1, staffId: 1, updatedAt: -1 });
storeScoped(agentStockSchema);

const agentStockRequestSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  lines: { type: [stockLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length > 0 && v.length <= 30 },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending', index: true },
  requestNote: { type: String, trim: true, maxlength: 500, default: '' },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
  reviewedBy: { type: ObjectId, ref: 'User' },
  reviewedAt: Date,
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
agentStockRequestSchema.index({ storeId: 1, status: 1, createdAt: -1 });
storeScoped(agentStockRequestSchema);

const agentStockMovementSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  itemKey: { type: String, required: true, maxlength: 100 },
  kind: { type: String, enum: ['product', 'bag', 'box', 'accessory', 'testerbox', 'other'], required: true },
  name: { type: String, required: true, maxlength: 160 },
  variantId: { type: ObjectId, ref: 'ProductVariant' },
  delta: { type: Number, required: true },
  before: { type: Number, required: true, min: 0 },
  after: { type: Number, required: true, min: 0 },
  unitCost: { type: Number, min: 0, default: 0 },
  type: { type: String, enum: ['admin_issue', 'sale', 'transfer_out', 'transfer_in', 'franchise_supply', 'damaged', 'return', 'adjustment'], required: true },
  refKind: { type: String, enum: ['AgentStockRequest', 'AgentSale', 'AgentStockTransfer', 'FranchiseSupply', 'Manual'], default: 'Manual' },
  refId: ObjectId,
  note: { type: String, maxlength: 500 },
  by: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
agentStockMovementSchema.index({ storeId: 1, staffId: 1, createdAt: -1 });
storeScoped(agentStockMovementSchema);
const immutableMovement = function () { throw new Error('Agent stock movements are append-only'); };
['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndDelete', 'deleteOne', 'deleteMany', 'findOneAndReplace', 'replaceOne']
  .forEach((operation) => agentStockMovementSchema.pre(operation, immutableMovement));

const agentSaleSchema = new Schema({
  saleNumber: { type: String, required: true, unique: true },
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  customerId: { type: ObjectId, ref: 'Customer', index: true },
  customer: {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, trim: true, maxlength: 30 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  },
  lines: { type: [stockLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length > 0 && v.length <= 30 },
  saleType: { type: String, enum: ['product', 'deal'], default: 'product', index: true },
  dealName: { type: String, trim: true, maxlength: 120, default: '' },
  revenue: { type: Number, min: 0, required: true },
  cost: { type: Number, min: 0, required: true },
  profit: { type: Number, required: true },
  margin: { type: Number, min: 0, max: 100, default: 0 },
  staffProfit: { type: Number, min: 0, default: null },
  staffMargin: { type: Number, min: 0, max: 100, default: null },
  staffProfitConfigured: { type: Boolean, default: false },
  paymentStatus: { type: String, enum: ['Paid', 'Pending', 'Partially Paid'], default: 'Paid', index: true },
  amountReceived: { type: Number, min: 0, default: 0 },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  soldAt: { type: Date, default: Date.now, index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
agentSaleSchema.index({ storeId: 1, staffId: 1, soldAt: -1 });
storeScoped(agentSaleSchema);

const agentStockTransferSchema = new Schema({
  transferNumber: { type: String, required: true, unique: true },
  fromStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  toStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  lines: { type: [stockLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length > 0 && v.length <= 30 },
  status: { type: String, enum: ['Pending', 'Accepted', 'Rejected'], default: 'Pending', index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  decisionNote: { type: String, trim: true, maxlength: 500, default: '' },
  decidedBy: { type: ObjectId, ref: 'User' },
  decidedAt: Date,
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
agentStockTransferSchema.index({ storeId: 1, fromStaffId: 1, createdAt: -1 });
agentStockTransferSchema.index({ storeId: 1, toStaffId: 1, status: 1, createdAt: -1 });
storeScoped(agentStockTransferSchema);

const franchiseSchema = new Schema({
  franchiseNumber: { type: String, required: true, unique: true },
  agentStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  ownerName: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254 },
  address: { type: String, trim: true, maxlength: 250 },
  city: { type: String, trim: true, maxlength: 80 },
  notes: { type: String, trim: true, maxlength: 1000 },
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Active', index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
franchiseSchema.index({ storeId: 1, agentStaffId: 1, createdAt: -1 });
storeScoped(franchiseSchema);
softDelete(franchiseSchema);

const franchiseStockSchema = new Schema({
  franchiseId: { type: ObjectId, ref: 'Franchise', required: true, index: true },
  agentStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  itemKey: { type: String, required: true, maxlength: 100 },
  kind: { type: String, enum: ['product', 'bag', 'box', 'accessory', 'testerbox', 'other'], required: true },
  variantId: { type: ObjectId, ref: 'ProductVariant' },
  name: { type: String, required: true, maxlength: 160 },
  quantity: { type: Number, min: 0, default: 0 },
  unitCost: { type: Number, min: 0, default: 0 },
}, { timestamps: true });
franchiseStockSchema.index({ storeId: 1, franchiseId: 1, itemKey: 1 }, { unique: true });
storeScoped(franchiseStockSchema);

const franchiseSupplySchema = new Schema({
  supplyNumber: { type: String, required: true, unique: true },
  agentStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  franchiseId: { type: ObjectId, ref: 'Franchise', required: true, index: true },
  lines: { type: [stockLineSchema], required: true, validate: (v) => Array.isArray(v) && v.length > 0 && v.length <= 30 },
  revenue: { type: Number, min: 0, required: true }, // amount billed to franchise
  cost: { type: Number, min: 0, required: true }, // agent's acquisition cost
  profit: { type: Number, required: true },
  margin: { type: Number, min: 0, max: 100, default: 0 },
  paidAmount: { type: Number, min: 0, default: 0 },
  balanceDue: { type: Number, min: 0, default: 0 },
  paymentStatus: { type: String, enum: ['Unpaid', 'Partially Paid', 'Paid'], default: 'Unpaid', index: true },
  suppliedAt: { type: Date, default: Date.now, index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  payments: [{ amount: Number, method: String, reference: String, receivedAt: { type: Date, default: Date.now }, receivedBy: { type: ObjectId, ref: 'User' } }],
}, { timestamps: true });
franchiseSupplySchema.index({ storeId: 1, agentStaffId: 1, suppliedAt: -1 });
storeScoped(franchiseSupplySchema);

const teamRoomSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  description: { type: String, trim: true, maxlength: 300, default: '' },
  isDefault: { type: Boolean, default: false },
  isDirect: { type: Boolean, default: false, index: true },
  directPairKey: { type: String, default: undefined },
  historyClearedAt: { type: Date, default: null },
  members: [{ type: ObjectId, ref: 'Staff' }],
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
teamRoomSchema.index({ storeId: 1, name: 1 }, { unique: true });
teamRoomSchema.index(
  { storeId: 1, directPairKey: 1 },
  { unique: true, partialFilterExpression: { isDirect: true, directPairKey: { $type: 'string' } } },
);
storeScoped(teamRoomSchema);

const teamAttachmentSchema = new Schema({
  filename: { type: String, required: true, maxlength: 160 },
  contentType: { type: String, required: true, maxlength: 120 },
  size: { type: Number, required: true, min: 1, max: 3 * 1024 * 1024 },
  data: { type: Buffer, required: true },
}, { timestamps: { createdAt: true, updatedAt: false } });
const teamPollOptionSchema = new Schema({
  text: { type: String, required: true, trim: true, maxlength: 100 },
  voters: [{ type: ObjectId, ref: 'Staff' }],
});
const teamPollSchema = new Schema({
  question: { type: String, required: true, trim: true, maxlength: 240 },
  options: { type: [teamPollOptionSchema], required: true, validate: (v) => Array.isArray(v) && v.length >= 2 && v.length <= 8 },
  allowMultiple: { type: Boolean, default: false },
  createdBy: { type: ObjectId, ref: 'Staff', required: true },
});
const teamReactionSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true },
  emoji: { type: String, required: true, maxlength: 12 },
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const teamMessageSchema = new Schema({
  roomId: { type: ObjectId, ref: 'TeamRoom', required: true, index: true },
  authorStaffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  authorName: { type: String, required: true, maxlength: 100 },
  kind: { type: String, enum: ['message', 'note', 'announcement', 'attachment', 'audio', 'poll'], default: 'message' },
  text: { type: String, trim: true, maxlength: 3000, default: '' },
  attachments: { type: [teamAttachmentSchema], default: [] },
  poll: { type: teamPollSchema, default: null },
  reactions: { type: [teamReactionSchema], default: [] },
  recipientStaffIds: [{ type: ObjectId, ref: 'Staff' }],
  receipts: [{
    staffId: { type: ObjectId, ref: 'Staff', required: true },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
  }],
  hiddenFor: [{ type: ObjectId, ref: 'Staff' }],
  deletedForEveryone: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: ObjectId, ref: 'Staff' },
  editedAt: { type: Date, default: null },
  pinned: { type: Boolean, default: false },
  pinnedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
teamMessageSchema.index({ storeId: 1, roomId: 1, createdAt: -1 });
teamMessageSchema.index({ storeId: 1, roomId: 1, updatedAt: -1 });
storeScoped(teamMessageSchema);

module.exports = {
  AgentStock: model('AgentStock', agentStockSchema),
  AgentStockRequest: model('AgentStockRequest', agentStockRequestSchema),
  AgentStockMovement: model('AgentStockMovement', agentStockMovementSchema),
  AgentSale: model('AgentSale', agentSaleSchema),
  AgentStockTransfer: model('AgentStockTransfer', agentStockTransferSchema),
  Franchise: model('Franchise', franchiseSchema),
  FranchiseStock: model('FranchiseStock', franchiseStockSchema),
  FranchiseSupply: model('FranchiseSupply', franchiseSupplySchema),
  TeamRoom: model('TeamRoom', teamRoomSchema),
  TeamMessage: model('TeamMessage', teamMessageSchema),
};
