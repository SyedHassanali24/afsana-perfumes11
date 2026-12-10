const test = require('node:test');
const assert = require('node:assert/strict');
const { canViewProfit, canViewCosts, visibleStockLines } = require('../services/employeeOpsPrivacy');

const all = new Set(['profit.view']);

test('cost and profit visibility requires the separate profit permission', () => {
  const perms = { can: () => null, deniedFields: new Set() };
  assert.equal(canViewProfit(perms), false);
  assert.equal(canViewCosts(perms), false);
});

test('profit permission can still respect denied profit or cost fields', () => {
  const perms = { can: (module, action) => module === 'profit' && action === 'view' ? [{ kind: 'assigned', values: [] }] : null, deniedFields: new Set(['product.costPrice']) };
  assert.equal(canViewProfit(perms), true);
  assert.equal(canViewCosts(perms), false);
  perms.deniedFields.add('order.profit');
  assert.equal(canViewProfit(perms), false);
});

test('financial stock line values are stripped when the user lacks the relevant visibility', () => {
  const line = { name: 'Rose Oud', quantity: 1, unitPrice: 2200, lineTotal: 2200, unitCost: 900, lineCost: 900, lineProfit: 1300 };
  const hidden = visibleStockLines([line], { can: () => null, deniedFields: new Set() })[0];
  assert.equal(hidden.name, 'Rose Oud');
  assert.equal(hidden.unitCost, undefined);
  assert.equal(hidden.lineCost, undefined);
  assert.equal(hidden.lineProfit, undefined);
  const visible = visibleStockLines([line], { can: (module) => module === 'profit' ? [{ kind: 'all', values: [] }] : null, deniedFields: new Set() })[0];
  assert.equal(visible.unitCost, 900);
  assert.equal(visible.lineCost, 900);
  assert.equal(visible.lineProfit, 1300);
});
