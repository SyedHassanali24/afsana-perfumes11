const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const session = { tx: 'payroll-draft-status' };
const item = {
  staffId: 'staff-1', monthlySalary: 35000, monthlyAllowance: 5000,
  additions: 0, unpaidLeaveDeduction: 0, otherDeductions: 0,
  deductions: 0, gross: 40000, netPay: 40000, paidAmount: 0,
  paymentStatus: 'Pending', adjustmentNote: '',
  toObject() { return { ...this }; },
};
const run = {
  _id: 'run-1', period: '2026-11', status: 'Draft', items: [item],
  async save(options) { assert.equal(options.session, session); },
};

stub('database/models/index.js', {
  EmployeePayrollRun: {
    findOne: () => ({ session: async () => run }),
  },
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async () => {} });

const Payroll = require('../services/employeePayrollService');
const ctx = {
  user: { _id: 'manager-1' },
  perms: { can: (_module, action) => action === 'edit' ? [{ kind: 'all' }] : [] },
};

test('zero-net adjustment does not turn an unapproved draft payroll run into Paid', async () => {
  const result = await Payroll.updateAdjustment(ctx, '2026-11', 'staff-1', {
    additions: 0, deductions: 40000, note: 'Full deduction review',
  });

  assert.equal(result.run.items[0].netPay, 0);
  assert.equal(result.run.items[0].paymentStatus, 'Paid');
  assert.equal(result.run.status, 'Draft');
  assert.equal(run.status, 'Draft');
});
