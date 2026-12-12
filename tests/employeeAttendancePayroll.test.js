const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const session = { tx: 'attendance-payroll' };
const staffId = 'staff-0001';
const rule = { _id: 'rule-0001', staffId, monthlySalary: 30000, monthlyAllowance: 0, effectiveFrom: new Date('2026-11-01T00:00:00Z'), effectiveTo: null };
const staff = { _id: staffId, name: 'Afsana Team Member', jobTitle: 'Sales Associate' };
const approvedUnpaid = {
  _id: 'leave-approved', staffId, leaveType: 'Unpaid',
  fromDate: new Date('2026-11-02T19:00:00Z'),
  toDate: new Date('2026-11-03T19:00:00Z'),
  status: 'Approved',
};
let leaveQuery;
let savedRun;

const query = (rows) => ({
  sort() { return this; },
  select() { return this; },
  session() { return this; },
  lean: async () => rows,
});
stub('database/models/index.js', {
  EmployeeSalaryRule: { find: () => query([rule]) },
  EmployeeLeaveRequest: { find: (filter) => { leaveQuery = filter; return query([approvedUnpaid]); } },
  Staff: { find: () => query([staff]) },
  EmployeePayrollRun: {
    findOne: () => ({ session: async () => null }),
    create: async (rows, options) => {
      assert.equal(options.session, session);
      savedRun = { _id: 'payroll-run-001', ...rows[0], items: rows[0].items };
      return [savedRun];
    },
  },
  EmployeePayrollPayment: {},
  Expense: {},
  nextNumber: async () => 'EPP000001',
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async () => {} });
const Payroll = require('../services/employeePayrollService');
const ctx = {
  user: { _id: 'admin-1' },
  perms: { can: (_module, action) => action === 'create' ? [{ kind: 'all' }] : [] },
};

test('payroll snapshots only approved unpaid leave and applies its prorated salary deduction', async () => {
  const result = await Payroll.generateRun(ctx, '2026-11', { note: 'November payroll' });
  const item = result.run.items[0];
  assert.equal(leaveQuery.status, 'Approved');
  assert.equal(leaveQuery.leaveType, 'Unpaid');
  assert.equal(item.unpaidLeaveDays, 2);
  assert.equal(item.unpaidLeaveDeduction, 2000);
  assert.equal(item.otherDeductions, 0);
  assert.equal(item.deductions, 2000);
  assert.equal(item.gross, 30000);
  assert.equal(item.netPay, 28000);
  assert.equal(result.run.deductionTotal, 2000);
  assert.equal(result.run.netTotal, 28000);
});
