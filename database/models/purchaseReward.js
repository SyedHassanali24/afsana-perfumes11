const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (n, s) => m(mongoose, n, s);

// One reward cycle per delivered order. A customer's next eligible delivered order
// creates a separate cycle even when earlier cycles have already been redeemed.
const purchaseRewardSchema = new Schema({
  customerId: { type: ObjectId, ref: 'Customer', required: true, index: true },
  orderId: { type: ObjectId, ref: 'Order', required: true },
  orderNumber: { type: String, required: true, uppercase: true, trim: true },
  status: { type: String, enum: ['Active', 'Redeemed', 'Expired', 'Revoked'], default: 'Active', index: true },
  activatedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  coupon30Id: { type: ObjectId, ref: 'Coupon' },
  coupon30Code: { type: String, uppercase: true, trim: true },
  coupon15Id: { type: ObjectId, ref: 'Coupon' },
  coupon15Code: { type: String, uppercase: true, trim: true },
  redeemedCouponId: { type: ObjectId, ref: 'Coupon' },
  redeemedAt: Date,
  redeemedOrderId: { type: ObjectId, ref: 'Order' },
  revokedAt: Date,
  revokeReason: { type: String, trim: true, maxlength: 300 },
  issuedBy: { type: String, enum: ['customer_claim', 'admin'], default: 'customer_claim' },
}, { timestamps: true });
purchaseRewardSchema.index({ orderId: 1, storeId: 1 }, { unique: true });
purchaseRewardSchema.index({ customerId: 1, status: 1, activatedAt: -1 });
purchaseRewardSchema.index({ status: 1, expiresAt: 1 });

// Short-lived email OTP challenge. Store only the OTP digest, never the raw code.
const purchaseRewardChallengeSchema = new Schema({
  orderId: { type: ObjectId, ref: 'Order', required: true, index: true },
  customerId: { type: ObjectId, ref: 'Customer', required: true, index: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  phoneDigest: { type: String, required: true },
  otpDigest: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
  verifiedAt: Date,
  consumedAt: Date,
  requestIpDigest: String,
}, { timestamps: true });
purchaseRewardChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
purchaseRewardChallengeSchema.index({ orderId: 1, customerId: 1, createdAt: -1 });

module.exports = {
  PurchaseReward: model('PurchaseReward', purchaseRewardSchema),
  PurchaseRewardChallenge: model('PurchaseRewardChallenge', purchaseRewardChallengeSchema),
};
