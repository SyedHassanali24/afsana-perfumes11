const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const aggregateCalls = { sales: [], supplies: [] };
const fakeRows = {
  sales: [{ sales: 1, units: 1, revenue: 100, cost: 0, profit: 0, customers: [] }],
  salesByAgent: [],
  supplies: [{ supplies: 2, units: 3, revenue: 200, cost: 0, profit: 0, outstanding: 50, paid: 150 }],
  suppliesByAgent: [],
};

stub('database/models/index.js', {
  AgentSale: {
    aggregate: async (pipeline) => {
      aggregateCalls.sales.push(pipeline);
      return aggregateCalls.sales.length === 1 ? fakeRows.sales : fakeRows.salesByAgent;
    },
  },
  FranchiseSupply: {
    aggregate: async (pipeline) => {
      aggregateCalls.supplies.push(pipeline);
      return aggregateCalls.supplies.length === 1 ? fakeRows.supplies : fakeRows.suppliesByAgent;
    },
  },
  Staff: {
    find: () => ({ select: () => ({ lean: async () => [] }) }),
  },
});
stub('middleware/errors.js', { E: {
  forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
  notFound: (message) => Object.assign(new Error(message), { status: 404 }),
  badRequest: (message) => Object.assign(new Error(message), { status: 400 }),
  conflict: (message) => Object.assign(new Error(message), { status: 409 }),
} });
stub('middleware/pagination.js', {
  paging: () => ({ page: 1, limit: 50, skip: 0 }),
  pageMeta: (total, page, limit) => ({ total, page, limit }),
  escapeRegex: (value) => value,
});
stub('services/tx.js', { withTx: async (fn) => fn({}) });
stub('services/audit.js', { audit: async () => {} });
stub('services/phone.js', { normalizePhone: (value) => value });
stub('services/employeeOpsPrivacy.js', {
  granted: (perms, module, action) => !!perms.can(module, action),
  canViewProfit: () => false,
  canViewCosts: () => false,
  visibleStockLines: (lines) => lines,
  visibleAgentPerformance: (rows) => rows,
});
stub('services/employeeOpsMath.js', { weightedAverageCost: () => 0 });
stub('services/agentCommissionService.js', { createForSaleCommission: async () => null });
stub('services/agentOperationsPeriodService.js', { assertPeriodOpen: async () => {} });
stub('services/agentCommissionRules.js', { periodForDate: () => '2026-12' });

const Ops = require('../services/employeeOpsService');

test('monthly report applies franchise assigned scope independently from all-scope agent sales', async () => {
  const ctx = {
    user: { _id: 'user-1' },
    staff: { _id: 'staff-own' },
    perms: {
      can(module, action) {
        if (action !== 'view') return null;
        if (module === 'agentSales') return [{ kind: 'all', values: [] }];
        if (module === 'franchiseSupplies') return [{ kind: 'assigned', values: [] }];
        return null;
      },
    },
  };

  await Ops.monthlyReport(ctx, {});
  const salesFilter = aggregateCalls.sales[0][0].$match;
  const franchiseFilter = aggregateCalls.supplies[0][0].$match;
  assert.equal(salesFilter.staffId, undefined, 'all-scope sales report remains unrestricted');
  assert.equal(franchiseFilter.agentStaffId, 'staff-own', 'franchise data remains restricted to the linked employee');
});
