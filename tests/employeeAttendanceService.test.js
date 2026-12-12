const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
const session = { tx: 'employee-attendance' };
const state = { attendance: [], leaves: [], audits: [], leaveVersion: 0 };
let sequence = 0;
const id = (value) => String(value || '');
const matchesLeave = (row, filter) => {
  if (!row) return false;
  if (filter.staffId && id(row.staffId) !== id(filter.staffId)) return false;
  if (filter._id && filter._id.$ne && id(row._id) === id(filter._id.$ne)) return false;
  if (filter.status === 'Approved' && row.status !== 'Approved') return false;
  if (filter.status && Array.isArray(filter.status.$in) && !filter.status.$in.includes(row.status)) return false;
  if (filter.fromDate?.$lte && row.fromDate > filter.fromDate.$lte) return false;
  if (filter.toDate?.$gte && row.toDate < filter.toDate.$gte) return false;
  return true;
};
const doc = (row) => ({
  ...row,
  async save() { return this; },
  toObject() { return { ...this }; },
});
stub('database/models/index.js', {
  EmployeeAttendance: {
    findOne: (filter) => ({ session: async () => state.attendance.find((row) => id(row.staffId) === id(filter.staffId) && row.date.getTime() === filter.date.getTime()) || null }),
    create: async (rows, options) => {
      assert.equal(options.session, session);
      const row = doc({ _id: 'att-' + (++sequence), ...rows[0] });
      state.attendance.push(row);
      return [row];
    },
  },
  EmployeeLeaveRequest: {
    findOne: (filter) => ({
      session: () => ({ lean: async () => state.leaves.find((row) => matchesLeave(row, filter)) || null }),
    }),
    findById: (leaveId) => ({ session: async () => state.leaves.find((row) => id(row._id) === id(leaveId)) || null }),
    create: async (rows, options) => {
      assert.equal(options.session, session);
      const row = doc({ _id: 'leave-' + (++sequence), ...rows[0] });
      state.leaves.push(row);
      return [row];
    },
  },
  Staff: {
    findOne: () => ({ select: () => ({ lean: async () => ({ _id: 'staff-1' }) }) }),
    updateOne: async () => { state.leaveVersion += 1; },
  },
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async (_ctx, event, activeSession) => { state.audits.push({ event, session: activeSession }); } });
const Service = require('../services/employeeAttendanceService');

const selfCtx = {
  user: { _id: 'user-1' },
  staff: { _id: 'staff-1' },
  perms: { can: (module) => [{ kind: 'assigned', values: [] }] },
};
const managerCtx = {
  user: { _id: 'manager-1' },
  staff: { _id: 'manager-staff' },
  perms: { can: () => [{ kind: 'all', values: [] }] },
};

test('employee check-in is self-only and duplicate check-ins are rejected', async () => {
  const result = await Service.checkIn(selfCtx);
  assert.equal(result.attendance.staffId, 'staff-1');
  assert.equal(result.attendance.status, 'Present');
  assert.ok(result.attendance.checkInAt);
  assert.equal(state.attendance.length, 1);
  await assert.rejects(() => Service.checkIn(selfCtx), /already checked in/i);
  assert.equal(state.audits[0].event.action, 'employee_attendance.checked_in');
  assert.equal(state.audits[0].session, session);
});

test('employee check-out needs a check-in and records worked minutes', async () => {
  const row = state.attendance[0];
  row.checkInAt = new Date(Date.now() - 90 * 60000);
  const result = await Service.checkOut(selfCtx);
  assert.ok(result.attendance.checkOutAt);
  assert.ok(result.attendance.workedMinutes >= 89);
  await assert.rejects(() => Service.checkOut(selfCtx), /already checked out/i);
  assert.equal(state.audits.at(-1).event.action, 'employee_attendance.checked_out');
});

test('leave requests cannot overlap existing pending or approved leave', async () => {
  const body = { leaveType: 'Unpaid', fromDate: '2026-12-14', toDate: '2026-12-15', reason: 'Personal matter' };
  const result = await Service.createLeaveRequest(selfCtx, body);
  assert.equal(result.leaveRequest.status, 'Pending');
  assert.equal(result.leaveRequest.days, 2);
  assert.equal(state.leaveVersion, 1, 'leave creation obtains the employee-level concurrency lock');
  await assert.rejects(() => Service.createLeaveRequest(selfCtx, body), /overlaps an existing/i);
  assert.equal(state.audits.at(-1).event.action, 'employee_leave.requested');
});

test('only all-employee reviewers can approve leave; approval is audited and reserves the date range', async () => {
  const request = state.leaves[0];
  await assert.rejects(() => Service.reviewLeaveRequest(selfCtx, request._id, { status: 'Approved' }), /all-employee approval/i);
  const lockBeforeReview = state.leaveVersion;
  const reviewed = await Service.reviewLeaveRequest(managerCtx, request._id, { status: 'Approved', reviewNote: 'Approved by manager' });
  assert.equal(reviewed.leaveRequest.status, 'Approved');
  assert.equal(reviewed.leaveRequest.reviewNote, 'Approved by manager');
  assert.equal(state.leaveVersion, lockBeforeReview + 1, 'leave review obtains the same employee-level concurrency lock');
  await assert.rejects(() => Service.createLeaveRequest(selfCtx, {
    leaveType: 'Casual', fromDate: '2026-12-15', toDate: '2026-12-16', reason: 'Family commitment',
  }), /overlaps an existing/i);
  assert.equal(state.audits.at(-1).event.action, 'employee_leave.reviewed');
});

test('an employee can cancel only their own pending leave request', async () => {
  const newRequest = await Service.createLeaveRequest(selfCtx, {
    leaveType: 'Sick', fromDate: '2026-12-20', toDate: '2026-12-20', reason: 'Medical appointment',
  });
  const cancelled = await Service.cancelLeaveRequest(selfCtx, newRequest.leaveRequest.id);
  assert.equal(cancelled.leaveRequest.status, 'Cancelled');
  await assert.rejects(() => Service.cancelLeaveRequest(selfCtx, newRequest.leaveRequest.id), /only pending/i);
  assert.equal(state.audits.at(-1).event.action, 'employee_leave.cancelled');
});
