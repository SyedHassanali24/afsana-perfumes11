const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const session = { tx: 'payroll-eligibility' };
const state = {
  staffFilter: null,
  staff: [
    { _id: 'staff-active', name: 'Active Employee', jobTitle: 'Agent', status: 'Active', isDeleted: false },
    { _id: 'staff-disabled', name: 'Disabled Employee', jobTitle: 'Agent', status: 'Disabled', isDeleted: false },
  ],
  rules: [
    { _id: 'rule-active', staffId: 'staff-active', monthlySalary: 30000, monthlyAllowance: 0, effectiveFrom: new Date('2026-10-31T19:00:00.000Z'), effectiveTo: null },
    { _id: 'rule-disabled', staffId: 'staff-disabled', monthlySalary: 28000, monthlyAllowance: 0, effectiveFrom: new Date('2026-10-31T19:00:00.000Z'), effectiveTo: null },
  ],
  created: null,
};

stub('database/models/index.js', {
  EmployeeSalaryRule: {
    find: () => ({ sort: () => ({ session: () => ({ lean: async () => state.rules }) }) }),
  },
  Staff: {
    find: (filter) => {
      state.staffFilter = filter;
      return {
        select: () => ({
          session: () => ({
            lean: async () => state.staff.filter((row) =>
              (!filter.isDeleted || row.isDeleted === false) &&
              (!filter.status || row.status === filter.status)
            ),
          }),
        }),
      };
    },
  },
  EmployeePayrollRun: {
    findOne: () => ({ session: async () => null }),
    create: async (rows, options) => {
      assert.equal(options.session, session);
      state.created = rows[0];
      return [{ _id: 'payroll-run-1', ...rows[0] }];
    },
  },
  EmployeeLeaveRequest: {
    find: () => ({ session: () => ({ lean: async () => [] }) }),
  },
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async () => {} });

const Payroll = require('../services/employeePayrollService');
const ctx = {
  user: { _id: 'owner-1' },
  perms: { can: () => [{ kind: 'all', values: [] }] },
};

test('payroll generation includes only active employees with effective salary rules', async () => {
  const result = await Payroll.generateRun(ctx, '2026-11', {});
  assert.deepEqual(state.staffFilter, { isDeleted: false, status: 'Active' });
  assert.deepEqual(result.run.items.map((item) => item.staffId), ['staff-active']);
  assert.equal(result.run.employeeCount, 1);
  assert.equal(state.created.items.length, 1);
});
