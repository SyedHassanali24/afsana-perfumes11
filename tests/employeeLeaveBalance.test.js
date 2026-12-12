const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const session = { tx: 'leave-balances' };
const state = { request: null, balances: [], approved: [], audits: [], leaveLock: 0 };
const id = (value) => String(value || '');
const doc = (row) => ({
  ...row,
  async save() {
    Object.assign(row, this);
    if (this.status === 'Approved' && !state.approved.some((item) => id(item._id) === id(this._id))) {
      state.approved.push({ ...this });
    }
    return this;
  },
});
const query = (get) => ({
  session() { return this; },
  async lean() {
    const value = get();
    if (Array.isArray(value)) return value.map((row) => ({ ...row }));
    return value ? { ...value } : null;
  },
  then(resolve, reject) { return Promise.resolve(get()).then(resolve, reject); },
});
const managerCtx = {
  user: { _id: 'manager-1' },
  perms: { can: (_module, action) => action === 'approve' || action === 'edit' ? [{ kind: 'all' }] : [] },
};

stub('database/models/index.js', {
  EmployeeAttendance: {},
  EmployeeLeaveRequest: {
    findById: () => query(() => state.request && doc(state.request)),
    findOne: (filter) => query(() => {
      if (filter._id?.$ne && id(state.request?._id) === id(filter._id.$ne)) return null;
      return state.approved.find(row =>
        id(row.staffId) === id(filter.staffId) &&
        (!filter.status || row.status === filter.status) &&
        (!filter.fromDate?.$gte || row.fromDate >= filter.fromDate.$gte) &&
        (!filter.fromDate?.$lt || row.fromDate < filter.fromDate.$lt) &&
        (!filter.fromDate?.$lte || row.fromDate <= filter.fromDate.$lte) &&
        (!filter.toDate?.$gte || row.toDate >= filter.toDate.$gte)
      ) || null;
    }),
    find: () => query(() => state.approved),
  },
  EmployeeLeaveBalance: {
    findOne: (filter) => query(() => {
      const row = state.balances.find(item =>
        id(item.staffId) === id(filter.staffId) &&
        item.year === filter.year && item.leaveType === filter.leaveType
      );
      return row ? doc(row) : null;
    }),
    create: async (rows, options) => {
      assert.equal(options.session, session);
      const row = doc({ _id: 'balance-' + (state.balances.length + 1), ...rows[0] });
      state.balances.push(row);
      return [row];
    },
  },
  EmployeeHoliday: {},
  EmployeeShift: {},
  EmployeeShiftAssignment: {},
  Staff: {
    updateOne: async () => { state.leaveLock += 1; },
    findOne: () => ({ select: () => ({ lean: async () => ({ _id: 'staff-1', name: 'Employee' }) }) }),
  },
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async (_ctx, event, activeSession) => { state.audits.push({ event, session: activeSession }); } });
const Service = require('../services/employeeAttendanceService');

test('paid leave approval requires a configured yearly entitlement and enforces remaining balance', async () => {
  state.request = doc({
    _id: 'leave-1', staffId: 'staff-1', leaveType: 'Annual',
    fromDate: new Date('2026-12-12T19:00:00.000Z'),
    toDate: new Date('2026-12-13T19:00:00.000Z'),
    days: 2, status: 'Pending', reviewNote: '',
  });
  state.approved = [{
    _id: 'leave-prior', staffId: 'staff-1', leaveType: 'Annual', status: 'Approved',
    fromDate: new Date('2026-12-02T19:00:00.000Z'),
    toDate: new Date('2026-12-03T19:00:00.000Z'), days: 2,
  }];

  await assert.rejects(
    () => Service.reviewLeaveRequest(managerCtx, 'leave-1', { status: 'Approved' }),
    /configure this employee.*leave balance/i,
  );
  assert.equal(state.request.status, 'Pending');

  state.balances.push({ _id: 'balance-1', staffId: 'staff-1', year: 2026, leaveType: 'Annual', entitlementDays: 3, adjustmentDays: 0 });
  await assert.rejects(
    () => Service.reviewLeaveRequest(managerCtx, 'leave-1', { status: 'Approved' }),
    /insufficient annual leave balance.*1 day/i,
  );
  assert.equal(state.request.status, 'Pending');

  state.balances[0].entitlementDays = 5;
  const approved = await Service.reviewLeaveRequest(managerCtx, 'leave-1', { status: 'Approved', reviewNote: 'Approved' });
  assert.equal(approved.leaveRequest.status, 'Approved');
  assert.equal(state.request.status, 'Approved');
  if (!state.approved.some((item) => id(item._id) === id(state.request._id))) state.approved.push({ ...state.request });
  assert.equal(state.audits.at(-1).event.action, 'employee_leave.reviewed');
  assert.equal(state.audits.at(-1).session, session);
});

test('leave balance configuration cannot reduce entitlement below already approved usage', async () => {
  const before = state.leaveLock;
  await assert.rejects(() => Service.saveLeaveBalance(managerCtx, {
    staffId: 'staff-1', year: 2026, leaveType: 'Annual',
    entitlementDays: 3, adjustmentDays: 0,
  }), /cannot be lower than leave already approved/i);
  assert.equal(state.leaveLock, before + 1);

  const saved = await Service.saveLeaveBalance(managerCtx, {
    staffId: 'staff-1', year: 2026, leaveType: 'Annual',
    entitlementDays: 6, adjustmentDays: 1, note: 'Annual policy',
  });
  assert.equal(saved.balance.remainingDays, 3);
  assert.equal(state.audits.at(-1).event.action, 'employee_leave.balance_updated');
});
