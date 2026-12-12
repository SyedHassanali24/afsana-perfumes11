const test = require('node:test');
const assert = require('node:assert/strict');
const { granted, canViewProfit, canViewCosts, visibleStockLines, visibleAgentPerformance } = require('../services/employeeOpsPrivacy');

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

test('monthly agent performance does not leak cost breakdown without cost visibility', () => {
  const row = {
    staffName: 'Agent One', revenue: 5000, cost: 2500, profit: 2500, margin: 50,
    directCost: 1500, directProfit: 1500, franchiseCost: 1000, franchiseProfit: 1000,
  };
  const perms = { can: (module) => module === 'profit' ? [{ kind: 'all', values: [] }] : null, deniedFields: new Set(['product.costPrice']) };
  const [safe] = visibleAgentPerformance([row], perms);
  assert.equal(safe.profit, 2500);
  assert.equal(safe.directProfit, 1500);
  assert.equal(safe.franchiseProfit, 1000);
  assert.equal(safe.cost, undefined);
  assert.equal(safe.directCost, undefined);
  assert.equal(safe.franchiseCost, undefined);
});

test('franchise financial aggregates require franchiseSupplies.view independently of sales view', () => {
  const perms = { can: (module) => module === 'agentSales' ? [{ kind: 'all', values: [] }] : null, deniedFields: new Set() };
  assert.equal(granted(perms, 'agentSales', 'view'), true);
  assert.equal(granted(perms, 'franchiseSupplies', 'view'), false);
});
