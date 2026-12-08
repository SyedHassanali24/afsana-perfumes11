const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/purchaseRewardRules');

const start = new Date('2026-12-01T10:00:00.000Z');
const atDay = (days) => new Date(start.getTime() + days * R.DAY_MS);

test('only delivered, non-returned, non-refunded orders can earn', () => {
  assert.equal(R.canEarnReward({ status: 'New' }), false);
  assert.equal(R.canEarnReward({ status: 'Shipped' }), false);
  assert.equal(R.canEarnReward({ status: 'Delivered', paymentStatus: 'Paid' }), true);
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
