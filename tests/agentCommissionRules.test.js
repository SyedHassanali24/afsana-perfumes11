const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateCommission, periodForDate, periodRange, chooseRule } = require('../services/agentCommissionRules');

test('percentage commission uses the configured revenue basis', () => {
  const result = calculateCommission({ revenue: 10000, profit: 4200 }, { basis: 'revenue', ratePercent: 5, fixedPerSale: 0, minSaleAmount: 0 });
  assert.deepEqual(result, { basis: 'revenue', baseAmount: 10000, percentageAmount: 500, fixedAmount: 0, amount: 500 });
});

test('profit commission uses actual server-calculated profit, never a client amount', () => {
  const result = calculateCommission({ revenue: 10000, profit: 3200 }, { basis: 'profit', ratePercent: 25, fixedPerSale: 0, minSaleAmount: 0 });
  assert.equal(result.baseAmount, 3200);
  assert.equal(result.amount, 800);
});

test('fixed per-sale incentive and minimum order threshold are applied consistently', () => {
  const rule = { basis: 'revenue', ratePercent: 2.5, fixedPerSale: 150, minSaleAmount: 3000 };
  assert.equal(calculateCommission({ revenue: 2999, profit: 500 }, rule).amount, 0);
  assert.equal(calculateCommission({ revenue: 4000, profit: 900 }, rule).amount, 250);
});

test('fixed incentives are not awarded on zero-value sales', () => {
  const result = calculateCommission({ revenue: 0, profit: 0 }, { basis: 'revenue', ratePercent: 0, fixedPerSale: 500, minSaleAmount: 0 });
  assert.equal(result.amount, 0);
});

test('commission period follows the timestamp on the sale, in YYYY-MM format', () => {
  assert.equal(periodForDate('2026-12-11T00:05:00.000Z'), '2026-12');
  assert.equal(periodForDate('2026-01-01T00:00:00.000Z'), '2026-01');
  // 19:05 UTC is 00:05 on the first day of the next month in Pakistan.
  assert.equal(periodForDate('2026-11-30T19:05:00.000Z'), '2026-12');
  assert.equal(periodForDate('2026-12-31T19:30:00.000Z'), '2027-01');
  assert.throws(() => periodForDate('not-a-date'), /valid sale date/);
});

test('period ranges use Pakistan-local month boundaries', () => {
  const range = periodRange('2026-12');
  assert.equal(range.from.toISOString(), '2026-11-30T19:00:00.000Z');
  assert.equal(range.to.toISOString(), '2026-12-31T19:00:00.000Z');
  assert.throws(() => periodRange('2026-13'), /valid commission period/);
});

test('staff-specific active rule takes precedence over the default rule', () => {
  const defaults = { isActive: true, ratePercent: 3 };
  assert.equal(chooseRule({ isActive: true, ratePercent: 8 }, defaults).ratePercent, 8);
  assert.equal(chooseRule({ isActive: false, ratePercent: 8 }, defaults).ratePercent, 3);
  assert.equal(chooseRule(null, defaults).ratePercent, 3);
  assert.equal(chooseRule(null, { isActive: false }), null);
});
