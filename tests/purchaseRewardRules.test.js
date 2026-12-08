const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/purchaseRewardRules');

const start = new Date('2026-12-01T10:00:00.000Z');
const atDay = (days) => new Date(start.getTime() + days * R.DAY_MS);

test('only delivered, non-returned, non-refunded orders can earn', () => {
  assert.equal(R.canEarnReward({ status: 'New' }), false);
  assert.equal(R.canEarnReward({ status: 'Shipped' }), false);
  assert.equal(R.canEarnReward({ status: 'Delivered', paymentStatus: 'Paid' }), true);
  assert.equal(R.canEarnReward({ status: 'Delivered', paymentStatus: 'Pending' }), false);
  assert.equal(R.canEarnReward({ status: 'Delivered' }), false);
  assert.equal(R.canEarnReward({ status: 'Delivered', paymentStatus: 'Refunded' }), false);
  assert.equal(R.canEarnReward({ status: 'Delivered', returnStatus: 'Approved' }), false);
});

test('one reward cycle gives 30% for first 30 days', () => {
  assert.equal(R.tierAt(start, atDay(0)).percent, 30);
  assert.equal(R.tierAt(start, atDay(29)).percent, 30);
  assert.equal(R.tierAt(start, atDay(29.999)).percent, 30);
});

test('one reward cycle gives 15% from day 30 until day 45', () => {
  assert.equal(R.tierAt(start, atDay(30)).percent, 15);
  assert.equal(R.tierAt(start, atDay(44.999)).percent, 15);
  assert.equal(R.tierAt(start, atDay(45)), null);
});

test('future activation and invalid dates are not eligible', () => {
  assert.equal(R.tierAt(start, atDay(-1)), null);
  assert.equal(R.tierAt('not-a-date', atDay(1)), null);
});

test('each delivered order can be claimed once; existing reward blocks duplicate claim', () => {
  const order = { status: 'Delivered', paymentStatus: 'Paid' };
  assert.equal(R.isRewardClaimable(order, null), true);
  assert.equal(R.isRewardClaimable(order, { orderId: 'same-order' }), false);
  assert.equal(R.isRewardClaimable({ status: 'Cancelled' }, null), false);
});

test('expiry is exactly 45 days after activation', () => {
  assert.equal(R.rewardExpiry(start).getTime(), start.getTime() + 45 * R.DAY_MS);
});

test('a reward permits only the currently active discount tier', () => {
  const reward = { status: 'Active', activatedAt: start, expiresAt: atDay(45) };
  assert.equal(R.canRedeemReward(reward, '30', atDay(10)), true);
  assert.equal(R.canRedeemReward(reward, '15', atDay(10)), false);
  assert.equal(R.canRedeemReward(reward, '30', atDay(30)), false);
  assert.equal(R.canRedeemReward(reward, '15', atDay(30)), true);
  assert.equal(R.canRedeemReward(reward, '15', atDay(45)), false);
});

test('redeemed, revoked, expired, and malformed tier rewards cannot be redeemed', () => {
  const base = { activatedAt: start, expiresAt: atDay(45) };
  assert.equal(R.canRedeemReward({ ...base, status: 'Redeemed' }, '30', atDay(1)), false);
  assert.equal(R.canRedeemReward({ ...base, status: 'Revoked' }, '30', atDay(1)), false);
  assert.equal(R.canRedeemReward({ ...base, status: 'Active', redeemedAt: atDay(1) }, '30', atDay(2)), false);
  assert.equal(R.canRedeemReward({ ...base, status: 'Active' }, '99', atDay(1)), false);
});
