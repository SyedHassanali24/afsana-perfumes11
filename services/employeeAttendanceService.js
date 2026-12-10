const {
  EmployeeAttendance, EmployeeLeaveRequest, Staff,
} = require('../database/models');
const { E } = require('../middleware/errors');
const { withTx } = require('./tx');
const { audit } = require('./audit');
const R = require('./employeeAttendanceRules');

const id = (value) => String(value || '');
const canAll = (ctx, module, action) => (ctx.perms.can(module, action) || []).some((scope) => scope.kind === 'all');

function requireAll(ctx, module, action, message) {
  if (!canAll(ctx, module, action)) throw E.forbidden(message || 'This action requires all-employee access.');
}

function ownStaff(ctx) {
  if (!ctx.staff?._id) throw E.forbidden('This account is not linked to an employee profile.');
  return ctx.staff._id;
}

function scopedStaff(ctx, module, action, requested) {
  if (canAll(ctx, module, action)) return requested || null;
  const own = ownStaff(ctx);
  if (requested && id(requested) !== id(own)) {
    throw E.forbidden('You can access attendance and leave records only for your own employee account.');
  }
  return own;
}

function currentPeriod() {
  return R.pktDateKey(new Date()).slice(0, 7);
}

function rangeForQuery(period) {
  try { return R.periodRange(period || currentPeriod()); }
  catch (error) { throw E.badRequest(error.message); }
}

function dayForQuery(value) {
  try { return R.pktDayStart(value); }
  catch (error) { throw E.badRequest(error.message); }
}

function shapeAttendance(row) {
  const staff = row.staffId && row.staffId.name !== undefined ? row.staffId : null;
  return {
    id: row._id, staffId: staff ? staff._id : row.staffId,
    staffName: staff?.name || '', jobTitle: staff?.jobTitle || '',
    date: R.pktDateKey(row.date), status: row.status,
    checkInAt: row.checkInAt || null, checkOutAt: row.checkOutAt || null,
    workedMinutes: Number(row.workedMinutes || 0), note: row.note || '',
    source: row.source || 'Self',
  };
}

function shapeLeave(row) {
  const staff = row.staffId && row.staffId.name !== undefined ? row.staffId : null;
  return {
    id: row._id, staffId: staff ? staff._id : row.staffId,
    staffName: staff?.name || '', jobTitle: staff?.jobTitle || '',
    leaveType: row.leaveType, fromDate: R.pktDateKey(row.fromDate),
    toDate: R.pktDateKey(row.toDate), days: row.days,
    reason: row.reason, status: row.status,
    reviewNote: row.reviewNote || '', reviewedAt: row.reviewedAt || null,
    createdAt: row.createdAt,
  };
}

async function listAttendance(ctx, query = {}) {
  const staffId = scopedStaff(ctx, 'employeeAttendance', 'view', query.staffId);
  const range = rangeForQuery(query.period);
  const filter = { date: { $gte: range.from, $lt: range.to } };
  if (staffId) filter.staffId = staffId;
  const rows = await EmployeeAttendance.find(filter)
    .populate('staffId', 'name jobTitle')
    .sort({ date: -1, createdAt: -1 }).limit(1000).lean();
  const summary = { total: rows.length, Present: 0, Late: 0, 'Half Day': 0, Absent: 0, Remote: 0 };
  for (const row of rows) summary[row.status] = (summary[row.status] || 0) + 1;
  const allAccess = canAll(ctx, 'employeeAttendance', 'view');
  const employees = allAccess
    ? await Staff.find({ isDeleted: false, status: 'Active' }).select('name jobTitle').sort({ name: 1 }).limit(1000).lean()
    : [];
  return {
    period: query.period || currentPeriod(),
    attendance: rows.map(shapeAttendance),
    summary,
    employees: employees.map((row) => ({ id: row._id, name: row.name, jobTitle: row.jobTitle || '' })),
    canManage: canAll(ctx, 'employeeAttendance', 'edit'),
    canCheckIn: !allAccess || !!ctx.staff?._id,
  };
}

async function checkIn(ctx) {
  const staffId = ownStaff(ctx);
  const now = new Date();
  const date = R.pktDayStart(now);
  return withTx(async (session) => {
    let record = await EmployeeAttendance.findOne({ staffId, date }).session(session);
    if (record?.checkInAt) throw E.conflict('You have already checked in today.');
    if (!record) {
      const [created] = await EmployeeAttendance.create([{
        staffId, date, status: 'Present', checkInAt: now, workedMinutes: 0,
        source: 'Self', createdBy: ctx.user._id, updatedBy: ctx.user._id,
      }], { session });
      record = created;
    } else {
      record.status = 'Present';
      record.checkInAt = now;
      record.source = 'Self';
      record.updatedBy = ctx.user._id;
      await record.save({ session });
    }
    await audit(ctx, {
      action: 'employee_attendance.checked_in', module: 'employeeAttendance',
      recordId: record._id, newValue: { staffId, date: R.pktDateKey(date), checkInAt: now },
    }, session);
    return { attendance: shapeAttendance(record) };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('You have already checked in today.');
    throw error;
  });
}

async function checkOut(ctx) {
  const staffId = ownStaff(ctx);
  const now = new Date();
  const date = R.pktDayStart(now);
  return withTx(async (session) => {
    const record = await EmployeeAttendance.findOne({ staffId, date }).session(session);
    if (!record || !record.checkInAt) throw E.conflict('Check in before checking out.');
    if (record.checkOutAt) throw E.conflict('You have already checked out today.');
    let minutes;
    try { minutes = R.workedMinutes(record.checkInAt, now); }
    catch (error) { throw E.badRequest(error.message); }
    record.checkOutAt = now;
    record.workedMinutes = minutes;
    record.updatedBy = ctx.user._id;
    await record.save({ session });
    await audit(ctx, {
      action: 'employee_attendance.checked_out', module: 'employeeAttendance',
      recordId: record._id, newValue: { staffId, date: R.pktDateKey(date), checkOutAt: now, workedMinutes: minutes },
    }, session);
    return { attendance: shapeAttendance(record) };
  });
}

async function recordAttendance(ctx, body) {
  requireAll(ctx, 'employeeAttendance', 'edit', 'Manual attendance updates require all-employee edit access.');
  const date = dayForQuery(body.date);
  if (R.pktDateKey(date) > R.pktDateKey(new Date())) throw E.badRequest('Attendance cannot be recorded for a future date.');
  const staff = await Staff.findOne({ _id: body.staffId, isDeleted: false, status: 'Active' }).select('_id').lean();
  if (!staff) throw E.badRequest('Select an active employee.');
  return withTx(async (session) => {
    let record = await EmployeeAttendance.findOne({ staffId: body.staffId, date }).session(session);
    const before = record ? {
      status: record.status, note: record.note || '', checkInAt: record.checkInAt || null,
      checkOutAt: record.checkOutAt || null, workedMinutes: record.workedMinutes || 0,
    } : null;
    if (!record) {
      const [created] = await EmployeeAttendance.create([{
        staffId: body.staffId, date, status: body.status, note: body.note || '',
        source: 'Admin', createdBy: ctx.user._id, updatedBy: ctx.user._id,
      }], { session });
      record = created;
    } else {
      record.status = body.status;
      record.note = body.note || '';
      record.source = 'Admin';
      record.updatedBy = ctx.user._id;
      await record.save({ session });
    }
    await audit(ctx, {
      action: 'employee_attendance.manually_recorded', module: 'employeeAttendance',
      recordId: record._id, oldValue: before,
      newValue: { staffId: body.staffId, date: body.date, status: record.status, note: record.note },
    }, session);
    return { attendance: shapeAttendance(record) };
  });
}

async function listLeaveRequests(ctx, query = {}) {
  const staffId = scopedStaff(ctx, 'leaveRequests', 'view', query.staffId);
  const range = rangeForQuery(query.period);
  const filter = { fromDate: { $lt: range.to }, toDate: { $gte: range.from } };
  if (staffId) filter.staffId = staffId;
  if (query.status) filter.status = query.status;
  const rows = await EmployeeLeaveRequest.find(filter)
    .populate('staffId', 'name jobTitle')
    .sort({ fromDate: -1, createdAt: -1 }).limit(1000).lean();
  const allAccess = canAll(ctx, 'leaveRequests', 'view');
  const employees = allAccess
    ? await Staff.find({ isDeleted: false, status: 'Active' }).select('name jobTitle').sort({ name: 1 }).limit(1000).lean()
    : [];
  return {
    period: query.period || currentPeriod(),
    leaveRequests: rows.map(shapeLeave),
    employees: employees.map((row) => ({ id: row._id, name: row.name, jobTitle: row.jobTitle || '' })),
    canReview: canAll(ctx, 'leaveRequests', 'approve'),
  };
}

async function createLeaveRequest(ctx, body) {
  const staffId = ownStaff(ctx);
  const fromDate = dayForQuery(body.fromDate);
  const toDate = dayForQuery(body.toDate);
  const days = R.inclusiveDays(fromDate, toDate);
  if (days < 1 || days > 31) throw E.badRequest('A leave request must cover between 1 and 31 calendar days.');
  return withTx(async (session) => {
    // A write to the employee row serializes concurrent leave submissions for this employee.
    await Staff.updateOne({ _id: staffId }, { $inc: { leaveApprovalVersion: 1 } }, { session });
    const overlap = await EmployeeLeaveRequest.findOne({
      staffId, status: { $in: ['Pending', 'Approved'] },
      fromDate: { $lte: toDate }, toDate: { $gte: fromDate },
    }).session(session).lean();
    if (overlap) throw E.conflict('This leave request overlaps an existing pending or approved request.');
    const [request] = await EmployeeLeaveRequest.create([{
      staffId, leaveType: body.leaveType, fromDate, toDate, days,
      reason: body.reason, status: 'Pending', createdBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_leave.requested', module: 'leaveRequests',
      recordId: request._id,
      newValue: { staffId, leaveType: request.leaveType, fromDate: body.fromDate, toDate: body.toDate, days, reason: request.reason },
    }, session);
    return { leaveRequest: shapeLeave(request) };
  });
}

async function reviewLeaveRequest(ctx, leaveId, body) {
  requireAll(ctx, 'leaveRequests', 'approve', 'Leave approval requires all-employee approval access.');
  return withTx(async (session) => {
    const request = await EmployeeLeaveRequest.findById(leaveId).session(session);
    if (!request) throw E.notFound('Leave request not found.');
    if (request.status !== 'Pending') throw E.conflict('Only pending leave requests can be reviewed.');
    // Serialize reviews for the same employee so simultaneous approvals cannot overlap.
    await Staff.updateOne({ _id: request.staffId }, { $inc: { leaveApprovalVersion: 1 } }, { session });
    if (body.status === 'Approved') {
      const overlap = await EmployeeLeaveRequest.findOne({
        _id: { $ne: request._id }, staffId: request.staffId, status: 'Approved',
        fromDate: { $lte: request.toDate }, toDate: { $gte: request.fromDate },
      }).session(session).lean();
      if (overlap) throw E.conflict('This request overlaps an already approved leave period.');
    }
    const before = { status: request.status, reviewNote: request.reviewNote || '' };
    request.status = body.status;
    request.reviewNote = body.reviewNote || '';
    request.reviewedBy = ctx.user._id;
    request.reviewedAt = new Date();
    await request.save({ session });
    await audit(ctx, {
      action: 'employee_leave.reviewed', module: 'leaveRequests',
      recordId: request._id, oldValue: before,
      newValue: { status: request.status, reviewNote: request.reviewNote, staffId: request.staffId, leaveType: request.leaveType, days: request.days },
    }, session);
    return { leaveRequest: shapeLeave(request) };
  });
}

async function cancelLeaveRequest(ctx, leaveId) {
  const staffId = ownStaff(ctx);
  return withTx(async (session) => {
    const request = await EmployeeLeaveRequest.findById(leaveId).session(session);
    if (!request || id(request.staffId) !== id(staffId)) throw E.notFound('Leave request not found.');
    if (request.status !== 'Pending') throw E.conflict('Only pending leave requests can be cancelled.');
    request.status = 'Cancelled';
    request.cancelledBy = ctx.user._id;
    request.cancelledAt = new Date();
    await request.save({ session });
    await audit(ctx, {
      action: 'employee_leave.cancelled', module: 'leaveRequests',
      recordId: request._id, oldValue: { status: 'Pending' },
      newValue: { status: 'Cancelled', staffId },
    }, session);
    return { leaveRequest: shapeLeave(request) };
  });
}

module.exports = {
  listAttendance, checkIn, checkOut, recordAttendance,
  listLeaveRequests, createLeaveRequest, reviewLeaveRequest, cancelLeaveRequest,
};
