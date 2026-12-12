const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mongoose = require('mongoose');

const ROOT = path.join(__dirname, '..');
const state = { filter: null, supply: null, saveCount: 0, auditCount: 0 };

const FranchiseSupply = {
  findOne(filter) {
    state.filter = filter;
    return {
      session: async () => state.supply,
    };
  },
};

const stub = (relativePath, exports) => {
  const filename = require.resolve(path.join(ROOT, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};

stub('database/models/index.js', { FranchiseSupply });
stub('middleware/errors.js', {
  E: {
    forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
    notFound: (message) => Object.assign(new Error(message), { status: 404 }),
    badRequest: (message) => Object.assign(new Error(message), { status: 400 }),
    conflict: (message) => Object.assign(new Error(message), { status: 409 }),
  },
});
stub('middleware/pagination.js', {
  paging: () => ({ page: 1, limit: 20, skip: 0 }),
  pageMeta: (total, page, limit) => ({ total, page, limit }),
  escapeRegex: (value) => value,
});
stub('services/tx.js', { withTx: async (fn) => fn({}) });
stub('services/idempotency.js', { withIdempotency: async (_options, execute) => execute({}) });
stub('services/audit.js', { audit: async () => { state.auditCount += 1; } });
stub('services/phone.js', { normalizePhone: (value) => value });
stub('services/employeeOpsPrivacy.js', {
  granted: () => true,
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
const supplyId = new mongoose.Types.ObjectId();
const staffId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

function context(scope, staff) {
  return {
    user: { _id: userId },
    staff,
    perms: {
      can: (module, action) => module === 'franchiseSupplies' && action === 'edit'
        ? [{ kind: scope, values: [] }]
        : null,
    },
  };
}

test('assigned franchise payment scope rejects accounts without a linked Staff profile', async () => {
  state.filter = null;
  await assert.rejects(
    () => Ops.addFranchisePayment(context('assigned', null), supplyId, { amount: 25, method: 'Cash' }),
    (error) => error.status === 403 && /linked to an employee profile/i.test(error.message),
  );
  assert.equal(state.filter, null, 'no unscoped payment lookup may be attempted');
});

test('assigned franchise payment scope filters the payment lookup to the linked employee', async () => {
  state.filter = null;
  state.auditCount = 0;
  state.supply = {
    _id: supplyId,
    agentStaffId: staffId,
    revenue: 100,
    paidAmount: 0,
    balanceDue: 100,
    paymentStatus: 'Unpaid',
    payments: [],
    async save() { state.saveCount += 1; },
  };
  const result = await Ops.addFranchisePayment(context('assigned', { _id: staffId }), supplyId, { amount: 25, method: 'Cash' });
  assert.equal(String(state.filter.agentStaffId), String(staffId));
  assert.equal(state.supply.paidAmount, 25);
  assert.equal(state.supply.balanceDue, 75);
  assert.equal(result.supply.paymentStatus, 'Partially Paid');
  assert.equal(state.saveCount, 1);
  assert.equal(state.auditCount, 1);
});

test('franchise supply creation rejects accounts without a linked Staff profile before database work', async () => {
  state.filter = null;
  await assert.rejects(
    () => Ops.createFranchiseSupply(context('assigned', null), {
      franchiseId: new mongoose.Types.ObjectId(),
      lines: [{ itemKey: 'item-1', quantity: 1, unitPrice: 100 }],
    }),
    (error) => error.status === 403 && /employee profile/i.test(error.message),
  );
  assert.equal(state.filter, null, 'no unscoped franchise supply lookup may be attempted');
});
