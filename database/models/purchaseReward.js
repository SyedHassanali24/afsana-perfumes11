const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (n, s) => m(mongoose, n, s);

// One unclaimed reward is issued per delivered order. The 45-day clock starts
// only after the customer verifies and claims this specific purchase.
const purchaseRewardSchema = new Schema({
  customerId: { type: ObjectId, ref: 'Customer', required: true, index: true },
  orderId: { type: ObjectId, ref: 'Order', required: true },
  orderNumber: { type: String, required: true, uppercase: true, trim: true },
  status: { type: String, enum: ['Unclaimed', 'Active', 'Redeemed', 'Expired', 'Revoked'], default: 'Unclaimed', index: true },
  issuedAt: { type: Date, default: Date.now },
  activatedAt: Date,
  lastOtpRequestedAt: Date,
  expiresAt: Date,
  coupon30Id: { type: ObjectId, ref: 'Coupon' },
  coupon30Code: { type: String, uppercase: true, trim: true },
  coupon15Id: { type: ObjectId, ref: 'Coupon' },
  coupon15Code: { type: String, uppercase: true, trim: true },
  redeemedCouponId: { type: ObjectId, ref: 'Coupon' },
  redeemedAt: Date,
  redeemedOrderId: { type: ObjectId, ref: 'Order' },
  revokedAt: Date,
  revokeReason: { type: String, trim: true, maxlength: 300 },
  issuedBy: { type: String, enum: ['purchase_delivery', 'customer_claim', 'admin'], default: 'purchase_delivery' },
}, { timestamps: true });
storeScoped(purchaseRewardSchema);
purchaseRewardSchema.index({ orderId: 1, storeId: 1 }, { unique: true });
purchaseRewardSchema.index({ customerId: 1, status: 1, activatedAt: -1 });
purchaseRewardSchema.index({ status: 1, expiresAt: 1 });

const purchaseRewardChallengeSchema = new Schema({
  rewardId: { type: ObjectId, ref: 'PurchaseReward', required: true, index: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  otpDigest: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  verifiedAt: Date,
  consumedAt: Date,
}, { timestamps: true });
purchaseRewardChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
purchaseRewardChallengeSchema.index({ rewardId: 1, createdAt: -1 });

module.exports = {
  PurchaseReward: model('PurchaseReward', purchaseRewardSchema),
  PurchaseRewardChallenge: model('PurchaseRewardChallenge', purchaseRewardChallengeSchema),
};
