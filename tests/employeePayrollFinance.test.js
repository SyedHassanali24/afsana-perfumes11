const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const session = { tx: 'payroll' };
const events = { expenses: [], payments: [], audits: [], savedSessions: [] };
const line = {
  staffId: 'staff-1', staffName: 'Afsana Staff', jobTitle: 'Sales Associate',
  monthlySalary: 35000, monthlyAllowance: 5000, additions: 0, deductions: 0,
  gross: 40000, netPay: 40000, paidAmount: 0, paymentStatus: 'Pending',
  adjustmentNote: '',
};
const run = {
  _id: 'run-2026-10', period: '2026-10', status: 'Approved',
  items: [line], employeeCount: 1, grossTotal: 40000, deductionTotal: 0,
  netTotal: 40000, paidTotal: 0,
  async save(options) { events.savedSessions.push(options.session); },
};
let paymentSeq = 0;

stub('database/models/index.js', {
  EmployeePayrollRun: {
    findOne: () => ({ session: async (activeSession) => { events.lookupSession = activeSession; return run; } }),
  },
  EmployeePayrollPayment: {
    create: async (rows, options) => {
      events.paymentSession = options.session;
      const payment = { ...rows[0], _id: `pay-${++paymentSeq}` };
      events.payments.push(payment);
      return [payment];
    },
  },
  Expense: {
    create: async (rows, options) => {
      events.expenseSession = options.session;
      const expense = { ...rows[0], _id: `expense-${events.expenses.length + 1}` };
      events.expenses.push(expense);
      return [expense];
    },
  },
  nextNumber: async () => `EPP${String(paymentSeq + 1).padStart(6, '0')}`,
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/idempotency.js', { withIdempotency: async (_options, execute) => execute(session) });
stub('services/audit.js', { audit: async (_ctx, entry, activeSession) => { events.audits.push({ entry, session: activeSession }); } });

const Payroll = require('../services/employeePayrollService');
const ctx = {
  user: { _id: 'admin-1' },
  perms: { can: (_module, action) => action === 'approve' ? [{ kind: 'all' }] : [] },
};

test('each partial or full payroll disbursement creates exactly one protected Salaries expense in the same transaction', async () => {
  const first = await Payroll.recordPayment(ctx, '2026-10', {
    staffId: 'staff-1', amount: 12000, method: 'Cash', reference: 'CASH-001', note: 'First instalment',
  });
  assert.equal(first.payment.amount, 12000);
  assert.equal(first.run.items[0].balance, 28000);
  assert.equal(first.run.status, 'Partially Paid');

  const firstExpense = events.expenses[0];
  assert.equal(firstExpense.category, 'Salaries');
  assert.equal(firstExpense.amount, 12000);
  assert.equal(firstExpense.sourceType, 'employee_payroll');
  assert.equal(firstExpense.sourceId, first.payment.id);
  assert.match(firstExpense.description, /Payroll 2026-10 · Afsana Staff · EPP/);
  assert.equal(firstExpense.createdBy, 'admin-1');
  assert.equal(firstExpense.date.getTime(), first.payment.paidAt.getTime());

  const second = await Payroll.recordPayment(ctx, '2026-10', {
    staffId: 'staff-1', amount: 28000, method: 'Bank Transfer', reference: 'BANK-001',
  });
  assert.equal(second.payment.amount, 28000);
  assert.equal(second.run.status, 'Paid');
  assert.equal(events.expenses.length, 2);
  assert.deepEqual(events.expenses.map((e) => e.amount), [12000, 28000]);
  assert.deepEqual(events.expenses.map((e) => e.sourceId), events.payments.map((p) => p._id));

  assert.equal(events.lookupSession, session);
  assert.equal(events.paymentSession, session);
  assert.equal(events.expenseSession, session);
  assert.deepEqual(events.savedSessions, [session, session]);
  assert.equal(events.audits.length, 2);
});
