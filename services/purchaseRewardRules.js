// Purchase-based AFSANA reward policy. Pure functions: no database or runtime dependencies.
// A delivered order can earn one reward. Claiming starts that reward's own 45-day clock.
const DAY_MS = 24 * 60 * 60 * 1000;
const REWARD_DAYS_30 = 30;
const REWARD_DAYS_TOTAL = 45;

function canEarnReward(order) {
  if (!order || order.status !== 'Delivered' || order.paymentStatus !== 'Paid') return false;
  if (order.returnStatus && ['Pending', 'Approved', 'Received', 'Refunded'].includes(order.returnStatus)) return false;
  if (order.paymentStatus === 'Refunded' || order.paymentStatus === 'Partially Refunded') return false;
  return true;
}

function tierAt(activatedAt, now = new Date()) {
  const start = new Date(activatedAt).getTime();
  const current = new Date(now).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(current) || current < start) return null;
  const elapsed = current - start;
  if (elapsed < REWARD_DAYS_30 * DAY_MS) return { percent: 30, tier: 'first_30_days' };
  if (elapsed < REWARD_DAYS_TOTAL * DAY_MS) return { percent: 15, tier: 'days_31_to_45' };
  return null;
}

function rewardExpiry(activatedAt) {
  const start = new Date(activatedAt).getTime();
  if (!Number.isFinite(start)) throw new TypeError('A valid reward activation date is required.');
  return new Date(start + REWARD_DAYS_TOTAL * DAY_MS);
}

function isRewardClaimable(order, existingReward) {
  return canEarnReward(order) && !existingReward;
}

// A reward is consumed by either discount tier, so the unused alternative cannot
// be applied later. The checkout layer must persist this transition atomically.
function canRedeemReward(reward, couponTier, now = new Date()) {
  if (!reward || reward.status !== 'Active') return false;
  if (!['30', '15'].includes(String(couponTier))) return false;
  if (reward.redeemedAt || reward.redeemedCouponId || reward.redeemedOrderId) return false;
  if (new Date(now).getTime() >= new Date(reward.expiresAt).getTime()) return false;
  const tier = tierAt(reward.activatedAt, now);
  return !!tier && tier.percent === Number(couponTier);
}

module.exports = {
  DAY_MS,
  REWARD_DAYS_30,
  REWARD_DAYS_TOTAL,
  canEarnReward,
  tierAt,
  rewardExpiry,
  isRewardClaimable,
  canRedeemReward,
};
