'use strict';

const crypto = require('crypto');
const { Order, Return, PurchaseReward, PurchaseRewardChallenge, Coupon } = require('../database/models');
const { ApiError } = require('../middleware/errors');
const { secret } = require('../middleware/auth');
const { sendTransactionalEmail } = require('./otpMailer');
const { rewardExpiry } = require('./purchaseRewardRules');
const { withTx } = require('./tx');

const DAY_MS = 24 * 60 * 60 * 1000;
const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const digestOtp = (otp, challengeId) => crypto.createHmac('sha256', secret()).update(String(challengeId) + ':' + String(otp)).digest('hex');
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a || ''), 'hex');
  const right = Buffer.from(String(b || ''), 'hex');
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
};
const genericInvalid = () => new ApiError(400, 'REWARD_NOT_AVAILABLE', 'Reward details could not be verified. Check your order number and email, then try again.');
const cleanOrderNumber = (value) => String(value || '').trim().toUpperCase();

async function eligibleDeliveredOrder(number, recipient) {
  const order = await Order.findOne({ orderNumber: number, status: 'Delivered', paymentStatus: 'Paid' })
    .select('_id orderNumber customerId customer').lean();
  if (!order || !order.customerId || normalizeEmail(order.customer && order.customer.email) !== recipient) return null;
  const openOrCompletedReturn = await Return.exists({ orderId: order._id, status: { $in: ['Pending', 'Approved', 'Received', 'Refunded'] } });
  return openOrCompletedReturn ? null : order;
}

async function requestActivation({ orderNumber, email }) {
  const number = cleanOrderNumber(orderNumber);
  const recipient = normalizeEmail(email);
  if (!/^AFS-[A-Z0-9-]{4,30}$/.test(number) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw genericInvalid();

  const order = await eligibleDeliveredOrder(number, recipient);
  if (!order) throw genericInvalid();
  const reward = await PurchaseReward.findOne({ orderId: order._id, customerId: order.customerId, status: 'Unclaimed' });
  if (!reward) throw genericInvalid();

  const now = new Date();
  const cooldown = new Date(now.getTime() - 60 * 1000);
  const reserved = await PurchaseReward.findOneAndUpdate(
    { _id: reward._id, status: 'Unclaimed', $or: [{ lastOtpRequestedAt: { $exists: false } }, { lastOtpRequestedAt: { $lte: cooldown } }] },
    { $set: { lastOtpRequestedAt: now } },
    { new: true },
  );
  if (!reserved) throw new ApiError(429, 'OTP_COOLDOWN', 'A verification code was recently sent. Please wait one minute before requesting another.');

  const otp = String(crypto.randomInt(100000, 1000000));
  const challenge = await PurchaseRewardChallenge.create({
    rewardId: reward._id,
    customerId: order.customerId,
    email: recipient,
    otpDigest: 'pending',
    attempts: 0,
    expiresAt: new Date(now.getTime() + 10 * 60 * 1000),
  });
  challenge.otpDigest = digestOtp(otp, challenge._id);
  await challenge.save();

  const safeNumber = number.replace(/[&<>"]/g, '');
  const html = '<div style="font-family:Arial,sans-serif;color:#21172f;max-width:520px;margin:auto;padding:28px">' +
    '<p style="font-size:11px;letter-spacing:3px;color:#8b6b3f;font-weight:bold">AFSANA · THE ART OF SCENT</p>' +
    '<h2 style="font-size:23px">Your AFSANA privilege card</h2>' +
    '<p>Use this code to activate the reward for order <strong>' + safeNumber + '</strong>.</p>' +
    '<div style="font-size:32px;letter-spacing:9px;font-weight:bold;background:#f4f0e8;padding:18px;text-align:center;border-radius:10px">' + otp + '</div>' +
    '<p style="font-size:13px;color:#756d7d">This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>' +
    '</div>';
  try {
    await sendTransactionalEmail({
      to: recipient,
      subject: 'AFSANA privilege card activation',
      html,
      text: 'Your AFSANA reward activation code is ' + otp + '. It expires in 10 minutes.',
      idempotencyKey: 'afsana-reward-otp-' + String(challenge._id),
    });
  } catch (error) {
    await PurchaseRewardChallenge.deleteOne({ _id: challenge._id });
    await PurchaseReward.updateOne({ _id: reward._id, lastOtpRequestedAt: now }, { $unset: { lastOtpRequestedAt: 1 } });
    throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'We could not send the verification email. Please try again later.');
  }
  return { sent: true, expiresInSeconds: 600, message: 'A verification code has been sent to your order email.' };
}

async function verifyActivation({ orderNumber, email, otp }) {
  const number = cleanOrderNumber(orderNumber);
  const recipient = normalizeEmail(email);
  const code = String(otp || '').trim();
  if (!/^AFS-[A-Z0-9-]{4,30}$/.test(number) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || !/^\d{6}$/.test(code)) throw genericInvalid();

  const order = await eligibleDeliveredOrder(number, recipient);
  if (!order) throw genericInvalid();
  const reward = await PurchaseReward.findOne({ orderId: order._id, customerId: order.customerId, status: 'Unclaimed' });
  if (!reward) throw genericInvalid();
  const now = new Date();
  const challenge = await PurchaseRewardChallenge.findOne({
    rewardId: reward._id, customerId: order.customerId, email: recipient,
    consumedAt: { $exists: false }, expiresAt: { $gt: now },
  }).sort({ createdAt: -1 });
  if (!challenge || (challenge.attempts || 0) >= 5) throw new ApiError(400, 'INVALID_OTP', 'The verification code is invalid or expired. Request a new code.');

  const candidate = digestOtp(code, challenge._id);
  if (!safeEqual(candidate, challenge.otpDigest)) {
    const updated = await PurchaseRewardChallenge.findOneAndUpdate(
      { _id: challenge._id, consumedAt: { $exists: false }, expiresAt: { $gt: now }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } },
      { new: true },
    ).select('attempts');
    if (!updated || updated.attempts >= 5) throw new ApiError(429, 'OTP_LOCKED', 'Too many incorrect codes. Request a new verification code.');
    throw new ApiError(400, 'INVALID_OTP', 'The verification code is incorrect.');
  }

  return withTx(async (session) => {
    const consumed = await PurchaseRewardChallenge.findOneAndUpdate(
      { _id: challenge._id, otpDigest: candidate, consumedAt: { $exists: false }, expiresAt: { $gt: now }, attempts: { $lt: 5 } },
      { $set: { consumedAt: now, verifiedAt: now } },
      { new: true, session },
    );
    if (!consumed) throw new ApiError(400, 'INVALID_OTP', 'The verification code has expired or was already used.');

    const current = await PurchaseReward.findOne({ _id: reward._id, status: 'Unclaimed' }).session(session);
    if (!current) throw genericInvalid();

    const expiresAt = rewardExpiry(now);
    const day30 = new Date(now.getTime() + 30 * DAY_MS);
    const suffix = () => crypto.randomBytes(5).toString('hex').toUpperCase();
    const [coupon30, coupon15] = await Coupon.create([
      { code: 'AF30-' + suffix(), type: 'percentage', value: 30, minOrder: 0, usageLimit: 1, perCustomerLimit: 1, customerIds: [order.customerId], startsAt: now, expiresAt: day30, isActive: true, storeId: 'main' },
      { code: 'AF15-' + suffix(), type: 'percentage', value: 15, minOrder: 0, usageLimit: 1, perCustomerLimit: 1, customerIds: [order.customerId], startsAt: day30, expiresAt, isActive: true, storeId: 'main' },
    ], { session });

    current.status = 'Active';
    current.activatedAt = now;
    current.expiresAt = expiresAt;
    current.coupon30Id = coupon30._id;
    current.coupon30Code = coupon30.code;
    current.coupon15Id = coupon15._id;
    current.coupon15Code = coupon15.code;
    await current.save({ session });

    return {
      activated: true,
      reward: {
        orderNumber: number,
        status: 'Active',
        activatedAt: now,
        expiresAt,
        first30Days: { percent: 30, code: coupon30.code, endsAt: day30 },
        days31To45: { percent: 15, code: coupon15.code, startsAt: day30, endsAt: expiresAt },
      },
    };
  });
}

module.exports = { requestActivation, verifyActivation };
