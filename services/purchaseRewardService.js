'use strict';

const crypto = require('crypto');
const { Order, Return, PurchaseReward, PurchaseRewardChallenge, Coupon, AnalyticsEvent } = require('../database/models');
const { paging, pageMeta, escapeRegex } = require('../middleware/pagination');
const { audit } = require('./audit');
const { ApiError } = require('../middleware/errors');
const { secret } = require('../middleware/auth');
const { sendTransactionalEmail } = require('./otpMailer');
const { rewardExpiry } = require('./purchaseRewardRules');
const { withTx } = require('./tx');
const { scopeFilter } = require('../middleware/permissions');
const { ensurePurchaseRewardIndexes } = require('./purchaseRewardIndexes');
const REWARD_SCOPE_MAP = { stores: 'storeId' };
const rewardStoreFilter = (scopes, uid) => scopeFilter(scopes, uid, REWARD_SCOPE_MAP);

const DAY_MS = 24 * 60 * 60 * 1000;
const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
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
  await ensurePurchaseRewardIndexes();
  const number = cleanOrderNumber(orderNumber);
  const recipient = normalizeEmail(email);
  if (!/^AFS-[A-Z0-9-]{4,30}$/.test(number) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw genericInvalid();

  const order = await eligibleDeliveredOrder(number, recipient);
  if (!order) throw genericInvalid();
  const now = new Date();
  const reward = await PurchaseReward.findOne({
    orderId: order._id, customerId: order.customerId,
    $or: [{ status: 'Unclaimed' }, { status: 'Active', expiresAt: { $gt: now } }],
  });
  if (!reward) throw genericInvalid();

  const cooldown = new Date(now.getTime() - 60 * 1000);
  const reserved = await PurchaseReward.findOneAndUpdate(
    { _id: reward._id, status: { $in: ['Unclaimed', 'Active'] }, $or: [{ lastOtpRequestedAt: { $exists: false } }, { lastOtpRequestedAt: { $lte: cooldown } }] },
    { $set: { lastOtpRequestedAt: now } },
    { new: true },
  );
  if (!reserved) throw new ApiError(429, 'OTP_COOLDOWN', 'A verification code was recently sent. Please wait one minute before requesting another.');

  const otp = String(crypto.randomInt(100000, 1000000));
  // Only the newest code for this reward may be used. Invalidate every
  // outstanding challenge before storing the replacement so an older email
  // cannot become valid again after the newest challenge is consumed.
  await PurchaseRewardChallenge.updateMany(
    { rewardId: reward._id, consumedAt: { $exists: false } },
    { $set: { consumedAt: now } },
  );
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
  let deliveryStatus = 'unknown';
  let message = 'Your verification email request was accepted, but delivery status is not available. Check Inbox, Spam and Promotions.';
  try {
    const mailResult = await sendTransactionalEmail({
      to: recipient,
      subject: 'AFSANA privilege card activation',
      html,
      text: 'Your AFSANA reward activation code is ' + otp + '. It expires in 10 minutes.',
      idempotencyKey: 'afsana-reward-otp-' + String(challenge._id),
    });
    const reportedStatus = String(mailResult && mailResult.status || '').toLowerCase();
    deliveryStatus = ['pending', 'sent', 'delivered'].includes(reportedStatus) ? reportedStatus : 'unknown';
    message = deliveryStatus === 'delivered'
      ? 'Your email provider reports that the verification email was delivered. Check Spam or Promotions if it is not visible.'
      : deliveryStatus === 'sent'
        ? 'Your email provider reports that the verification email was sent, but inbox arrival is not confirmed. Check Inbox, Spam and Promotions.'
        : deliveryStatus === 'pending'
          ? 'Your verification email request was accepted and delivery is pending. Check Inbox, Spam and Promotions.'
          : 'Your verification email request was accepted, but delivery status is not available. Check Inbox, Spam and Promotions.';
  } catch (error) {
    await PurchaseRewardChallenge.deleteOne({ _id: challenge._id });
    await PurchaseReward.updateOne({ _id: reward._id, lastOtpRequestedAt: now }, { $unset: { lastOtpRequestedAt: 1 } });
    throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'We could not send the verification email. Please try again later.');
  }
  return { sent: true, expiresInSeconds: 600, deliveryStatus, message };
}

async function verifyActivation({ orderNumber, email, otp }) {
  await ensurePurchaseRewardIndexes();
  const number = cleanOrderNumber(orderNumber);
  const recipient = normalizeEmail(email);
  const code = String(otp || '').trim();
  if (!/^AFS-[A-Z0-9-]{4,30}$/.test(number) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || !/^\d{6}$/.test(code)) throw genericInvalid();

  const order = await eligibleDeliveredOrder(number, recipient);
  if (!order) throw genericInvalid();
  const now = new Date();
  const reward = await PurchaseReward.findOne({
    orderId: order._id, customerId: order.customerId,
    $or: [{ status: 'Unclaimed' }, { status: 'Active', expiresAt: { $gt: now } }],
  });
  if (!reward) throw genericInvalid();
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
    // Re-check the source purchase inside the same transaction that activates
    // the reward. The earlier lookup only authorizes the OTP request; it must
    // not be treated as current eligibility if an order was returned/refunded
    // while the customer was entering the code.
    const currentOrder = await Order.findOne({
      _id: order._id,
      customerId: order.customerId,
      status: 'Delivered',
      paymentStatus: 'Paid',
    }).select('_id customerId customer').session(session).lean();
    const currentReturn = currentOrder
      ? await Return.exists({ orderId: currentOrder._id, status: { $in: ['Pending', 'Approved', 'Received', 'Refunded'] } }).session(session)
      : true;
    if (!currentOrder || normalizeEmail(currentOrder.customer && currentOrder.customer.email) !== recipient || currentReturn) {
      throw genericInvalid();
    }

    const consumed = await PurchaseRewardChallenge.findOneAndUpdate(
      { _id: challenge._id, otpDigest: candidate, consumedAt: { $exists: false }, expiresAt: { $gt: now }, attempts: { $lt: 5 } },
      { $set: { consumedAt: now, verifiedAt: now } },
      { new: true, session },
    );
    if (!consumed) throw new ApiError(400, 'INVALID_OTP', 'The verification code has expired or was already used.');

    const current = await PurchaseReward.findOne({ _id: reward._id, status: { $in: ['Unclaimed', 'Active'] } }).session(session);
    if (!current) throw genericInvalid();

    // Re-scanning an already activated card can recover its existing codes, but
    // never creates a fresh cycle or restarts its countdown.
    if (current.status === 'Active') {
      if (!current.expiresAt || current.expiresAt <= now || !current.coupon30Code || !current.coupon15Code) throw genericInvalid();
      const day30Existing = new Date(new Date(current.activatedAt).getTime() + 30 * DAY_MS);
      return {
        activated: true,
        alreadyActive: true,
        reward: {
          orderNumber: number,
          status: 'Active',
          activatedAt: current.activatedAt,
          expiresAt: current.expiresAt,
          first30Days: { percent: 30, code: current.coupon30Code, endsAt: day30Existing },
          days31To45: { percent: 15, code: current.coupon15Code, startsAt: day30Existing, endsAt: current.expiresAt },
        },
      };
    }

    const expiresAt = rewardExpiry(now);
    const day30 = new Date(now.getTime() + 30 * DAY_MS);
    const suffix = () => crypto.randomBytes(5).toString('hex').toUpperCase();
    const [coupon30, coupon15] = await Coupon.create([
      { code: 'AF30-' + suffix(), type: 'percentage', value: 30, minOrder: 0, usageLimit: 1, perCustomerLimit: 1, customerIds: [order.customerId], startsAt: now, expiresAt: day30, isActive: true, storeId: current.storeId || 'main' },
      { code: 'AF15-' + suffix(), type: 'percentage', value: 15, minOrder: 0, usageLimit: 1, perCustomerLimit: 1, customerIds: [order.customerId], startsAt: day30, expiresAt, isActive: true, storeId: current.storeId || 'main' },
    ], { session, ordered: true });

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


function shapeAdminReward(row) {
  const customer = row.customerId || {};
  const order = row.orderId || {};
  return {
    id: row._id,
    orderNumber: order.orderNumber || row.orderNumber,
    customer: { name: customer.name || '', email: customer.email || '', phone: customer.phone || '' },
    order: { status: order.status || '', paymentStatus: order.paymentStatus || '', total: order.total || 0, createdAt: order.createdAt || null },
    status: row.status,
    issuedAt: row.issuedAt,
    activatedAt: row.activatedAt || null,
    expiresAt: row.expiresAt || null,
    coupon30Code: row.coupon30Code || '',
    coupon15Code: row.coupon15Code || '',
    redeemedAt: row.redeemedAt || null,
    redeemedOrderId: row.redeemedOrderId || null,
    revokedAt: row.revokedAt || null,
    revokeReason: row.revokeReason || '',
  };
}

async function expireActiveRewards(storeFilter = {}) {
  await ensurePurchaseRewardIndexes();
  const now = new Date();
  const expired = await PurchaseReward.find({ ...storeFilter, status: 'Active', expiresAt: { $lte: now } }).select('coupon30Id coupon15Id').lean();
  if (!expired.length) return;
  await PurchaseReward.updateMany({ ...storeFilter, _id: { $in: expired.map((row) => row._id) }, status: 'Active', expiresAt: { $lte: now } }, { $set: { status: 'Expired' } });
  const couponIds = expired.flatMap((row) => [row.coupon30Id, row.coupon15Id].filter(Boolean));
  if (couponIds.length) await Coupon.updateMany({ _id: { $in: couponIds } }, { $set: { isActive: false } });
}

async function listAdmin(query = {}, scopes, uid) {
  await ensurePurchaseRewardIndexes();
  const storeFilter = rewardStoreFilter(scopes, uid);
  await expireActiveRewards(storeFilter);
  const { page, limit, skip } = paging(query);
  const filter = { ...storeFilter };
  if (query.status) filter.status = query.status;
  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ orderNumber: pattern }, { coupon30Code: pattern }, { coupon15Code: pattern }];
  }
  const [rows, total, grouped] = await Promise.all([
    PurchaseReward.find(filter).populate('customerId', 'name email phone').populate('orderId', 'orderNumber status paymentStatus total createdAt')
      .sort({ issuedAt: -1 }).skip(skip).limit(limit).lean(),
    PurchaseReward.countDocuments(filter),
    PurchaseReward.aggregate([{ $match: storeFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  return {
    rewards: rows.map(shapeAdminReward),
    counts: Object.fromEntries(grouped.map((item) => [item._id, item.count])),
    pagination: pageMeta(total, page, limit),
  };
}

async function summaryAdmin(scopes, uid) {
  await ensurePurchaseRewardIndexes();
  const storeFilter = rewardStoreFilter(scopes, uid);
  await expireActiveRewards(storeFilter);
  const [total, grouped, qrVisits, uniqueVisitors, activated] = await Promise.all([
    PurchaseReward.countDocuments(storeFilter),
    PurchaseReward.aggregate([{ $match: storeFilter }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    AnalyticsEvent.countDocuments({ ...storeFilter, event: 'page_view', 'meta.path': '/privilege' }),
    AnalyticsEvent.distinct('visitorRef', { ...storeFilter, event: 'page_view', 'meta.path': '/privilege', visitorRef: { $type: 'string', $ne: '' } }),
    PurchaseReward.countDocuments({ ...storeFilter, activatedAt: { $exists: true, $ne: null } }),
  ]);
  const counts = Object.fromEntries(grouped.map((item) => [item._id, item.count]));
  return {
    total,
    qrVisits,
    uniqueQrVisitors: uniqueVisitors.length,
    activated,
    unclaimed: counts.Unclaimed || 0,
    active: counts.Active || 0,
    redeemed: counts.Redeemed || 0,
    expired: counts.Expired || 0,
    revoked: counts.Revoked || 0,
    activationRate: total ? Math.round((activated / total) * 1000) / 10 : 0,
  };
}

async function issueAdmin(ctx, orderNumber, scopes, uid) {
  await ensurePurchaseRewardIndexes();
  const storeFilter = rewardStoreFilter(scopes, uid);
  const number = cleanOrderNumber(orderNumber);
  const order = await Order.findOne({ ...storeFilter, orderNumber: number, status: 'Delivered', paymentStatus: 'Paid' }).select('_id orderNumber customerId customer storeId').lean();
  if (!order || !order.customerId || !validEmail(order.customer && order.customer.email)) throw genericInvalid();
  return withTx(async (session) => {
    const returned = await Return.exists({ orderId: order._id, status: { $in: ['Pending', 'Approved', 'Received', 'Refunded'] } }).session(session);
    if (returned) throw new ApiError(409, 'ORDER_NOT_ELIGIBLE', 'A returned or refunded order cannot receive a privilege reward.');
    const existing = await PurchaseReward.findOne({ orderId: order._id, ...storeFilter }).session(session);
    if (existing) throw new ApiError(409, 'REWARD_EXISTS', 'This order already has a reward record.');
    const [reward] = await PurchaseReward.create([{
      customerId: order.customerId, orderId: order._id, orderNumber: order.orderNumber, storeId: order.storeId || 'main',
      status: 'Unclaimed', issuedAt: new Date(), issuedBy: 'admin',
    }], { session });
    await audit(ctx, { action: 'purchase_reward.issued', module: 'coupons', recordId: reward._id, newValue: { orderNumber: order.orderNumber, customerId: order.customerId } }, session);
    return { reward: { id: reward._id, orderNumber: reward.orderNumber, status: reward.status, issuedAt: reward.issuedAt } };
  });
}

async function revokeAdmin(ctx, rewardId, reason, scopes, uid) {
  await ensurePurchaseRewardIndexes();
  const storeFilter = rewardStoreFilter(scopes, uid);
  const note = String(reason || '').trim();
  if (note.length < 3) throw new ApiError(400, 'VALIDATION_ERROR', 'Add a short reason for revoking this reward.');
  return withTx(async (session) => {
    const reward = await PurchaseReward.findOne({ _id: rewardId, ...storeFilter, status: { $in: ['Unclaimed', 'Active'] } }).session(session);
    if (!reward) throw new ApiError(409, 'REWARD_NOT_REVOCABLE', 'Only unclaimed or active rewards can be revoked.');
    const oldStatus = reward.status;
    reward.status = 'Revoked';
    reward.revokedAt = new Date();
    reward.revokeReason = note.slice(0, 300);
    await reward.save({ session });
    const couponIds = [reward.coupon30Id, reward.coupon15Id].filter(Boolean);
    if (couponIds.length) await Coupon.updateMany({ _id: { $in: couponIds } }, { $set: { isActive: false } }, { session });
    await audit(ctx, { action: 'purchase_reward.revoked', module: 'coupons', recordId: reward._id, oldValue: { status: oldStatus }, newValue: { status: 'Revoked', reason: reward.revokeReason } }, session);
    return { revoked: true, status: reward.status };
  });
}

module.exports = { requestActivation, verifyActivation, listAdmin, summaryAdmin, issueAdmin, revokeAdmin, expireActiveRewards };
