const {
  EmployeeAttendance, EmployeeLeaveRequest, EmployeeLeaveBalance,
  EmployeeHoliday, EmployeeShift, EmployeeShiftAssignment, Staff,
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
    canCheckIn: !!ctx.staff?._id,
  };
}

async function checkIn(ctx) {
  const staffId = ownStaff(ctx);
  const now = new Date();
  const date = R.pktDayStart(now);
  return withTx(async (session) => {
    let record = await EmployeeAttendance.findOne({ staffId, date }).session(session);
    if (record?.checkInAt) throw E.conflict('You have already checked in today.');
    let assignedShift = null;
    if (EmployeeShiftAssignment) {
      const assignment = await EmployeeShiftAssignment.findOne({
        staffId, effectiveFrom: { $lte: date },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gte: date } }],
      }).populate('shiftId', 'daysOfWeek startTime endTime graceMinutes isActive').session(session).lean();
      assignedShift = assignment?.shiftId || null;
    }
    const attendanceStatus = R.isLateCheckIn(now, date, assignedShift) ? 'Late' : 'Present';
    if (!record) {
      const [created] = await EmployeeAttendance.create([{
        staffId, date, status: attendanceStatus, checkInAt: now, workedMinutes: 0,
        source: 'Self', createdBy: ctx.user._id, updatedBy: ctx.user._id,
      }], { session });
      record = created;
    } else {
      record.status = attendanceStatus;
      record.checkInAt = now;
      record.source = 'Self';
      record.updatedBy = ctx.user._id;
      await record.save({ session });
    }
    await audit(ctx, {
      action: 'employee_attendance.checked_in', module: 'employeeAttendance',
      recordId: record._id, newValue: { staffId, date: R.pktDateKey(date), checkInAt: now, status: attendanceStatus, shiftId: assignedShift?._id || null },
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
  if (R.pktDateKey(fromDate).slice(0, 4) !== R.pktDateKey(toDate).slice(0, 4)) {
    throw E.badRequest('Submit separate leave requests for different calendar years so yearly leave balances remain accurate.');
  }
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
      if (['Annual', 'Sick', 'Casual'].includes(request.leaveType)) {
        const year = Number(R.pktDateKey(request.fromDate).slice(0, 4));
        const balance = await EmployeeLeaveBalance.findOne({
          staffId: request.staffId, year, leaveType: request.leaveType,
        }).session(session).lean();
        if (!balance) throw E.conflict('Configure this employee’s ' + request.leaveType.toLowerCase() + ' leave balance before approving this request.');
        const used = await leaveUsageForYear(request.staffId, year, request.leaveType, session);
        const available = Number(balance.entitlementDays || 0) + Number(balance.adjustmentDays || 0) - used;
        if (request.days > available) {
          throw E.conflict('Insufficient ' + request.leaveType.toLowerCase() + ' leave balance. Available: ' + Math.max(0, available) + ' day(s).');
        }
      }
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

async function leaveUsageForYear(staffId, year, leaveType, session) {
  const range = R.periodRange(String(year) + '-01');
  const rows = await EmployeeLeaveRequest.find({
    staffId, leaveType, status: 'Approved',
    fromDate: { $gte: range.from, $lt: new Date(Date.UTC(Number(year) + 1, 0, 1) - 5 * 3600000) },
  }).session(session || null).lean();
  return rows.reduce((sum, row) => sum + Number(row.days || 0), 0);
}

async function listLeaveBalances(ctx, query = {}) {
  const staffId = scopedStaff(ctx, 'leaveBalances', 'view', query.staffId);
  const year = Number(query.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw E.badRequest('Select a valid leave-balance year.');
  const filter = { year, ...(staffId ? { staffId } : {}) };
  const [balances, requests, employees] = await Promise.all([
    EmployeeLeaveBalance.find(filter).lean(),
    EmployeeLeaveRequest.find({
      ...(staffId ? { staffId } : {}),
      status: 'Approved',
      leaveType: { $in: ['Annual', 'Sick', 'Casual'] },
      fromDate: { $gte: R.periodRange(String(year) + '-01').from, $lt: new Date(Date.UTC(year + 1, 0, 1) - 5 * 3600000) },
    }).lean(),
    staffId
      ? Staff.find({ _id: staffId, isDeleted: false }).select('name jobTitle status').lean()
      : Staff.find({ isDeleted: false, status: 'Active' }).select('name jobTitle status').sort({ name: 1 }).limit(1000).lean(),
  ]);
  const balanceByKey = new Map(balances.map((row) => [id(row.staffId) + '|' + row.leaveType, row]));
  const usedByKey = new Map();
  for (const request of requests) {
    const key = id(request.staffId) + '|' + request.leaveType;
    usedByKey.set(key, (usedByKey.get(key) || 0) + Number(request.days || 0));
  }
  const leaveTypes = ['Annual', 'Sick', 'Casual'];
  const rows = employees.flatMap((employee) => leaveTypes.map((leaveType) => {
    const key = id(employee._id) + '|' + leaveType;
    const balance = balanceByKey.get(key);
    const usedDays = usedByKey.get(key) || 0;
    const entitlementDays = Number(balance?.entitlementDays || 0);
    const adjustmentDays = Number(balance?.adjustmentDays || 0);
    const totalDays = entitlementDays + adjustmentDays;
    return {
      staffId: employee._id, staffName: employee.name, jobTitle: employee.jobTitle || '',
      year, leaveType, configured: !!balance,
      entitlementDays, adjustmentDays, totalDays, usedDays,
      remainingDays: totalDays - usedDays,
      note: balance?.note || '',
    };
  }));
  return {
    year, balances: rows, employees: employees.map((row) => ({ id: row._id, name: row.name, jobTitle: row.jobTitle || '' })),
    canManage: canAll(ctx, 'leaveBalances', 'edit'),
  };
}

async function saveLeaveBalance(ctx, body) {
  requireAll(ctx, 'leaveBalances', 'edit', 'Leave balance changes require all-employee edit access.');
  const staff = await Staff.findOne({ _id: body.staffId, isDeleted: false, status: 'Active' }).select('name').lean();
  if (!staff) throw E.badRequest('Select an active employee.');
  const year = Number(body.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw E.badRequest('Select a valid leave-balance year.');
  return withTx(async (session) => {
    await Staff.updateOne({ _id: body.staffId }, { $inc: { leaveApprovalVersion: 1 } }, { session });
    const usedDays = await leaveUsageForYear(body.staffId, year, body.leaveType, session);
    const totalDays = Number(body.entitlementDays) + Number(body.adjustmentDays || 0);
    if (!Number.isFinite(totalDays) || totalDays < usedDays) {
      throw E.conflict('The configured balance cannot be lower than leave already approved for this employee and year.');
    }
    let balance = await EmployeeLeaveBalance.findOne({
      staffId: body.staffId, year, leaveType: body.leaveType,
    }).session(session);
    const before = balance ? {
      entitlementDays: balance.entitlementDays, adjustmentDays: balance.adjustmentDays, note: balance.note || '',
    } : null;
    if (!balance) {
      const [created] = await EmployeeLeaveBalance.create([{
        staffId: body.staffId, year, leaveType: body.leaveType,
        entitlementDays: body.entitlementDays, adjustmentDays: body.adjustmentDays || 0,
        note: body.note || '', createdBy: ctx.user._id, updatedBy: ctx.user._id,
      }], { session });
      balance = created;
    } else {
      balance.entitlementDays = body.entitlementDays;
      balance.adjustmentDays = body.adjustmentDays || 0;
      balance.note = body.note || '';
      balance.updatedBy = ctx.user._id;
      await balance.save({ session });
    }
    await audit(ctx, {
      action: 'employee_leave.balance_updated', module: 'leaveBalances',
      recordId: balance._id, oldValue: before,
      newValue: { staffId: body.staffId, year, leaveType: body.leaveType, entitlementDays: balance.entitlementDays, adjustmentDays: balance.adjustmentDays, usedDays },
    }, session);
    return {
      balance: {
        id: balance._id, staffId: body.staffId, staffName: staff.name, year, leaveType: body.leaveType,
        entitlementDays: balance.entitlementDays, adjustmentDays: balance.adjustmentDays,
        usedDays, remainingDays: balance.entitlementDays + balance.adjustmentDays - usedDays,
      },
    };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('A leave balance already exists for this employee, year and leave type. Refresh and update it.');
    throw error;
  });
}

async function listHolidays(ctx, query = {}) {
  if (!ctx.perms.can('workCalendar', 'view')) throw E.forbidden();
  const year = Number(query.year);
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw E.badRequest('Select a valid calendar year.');
  const from = R.periodRange(String(year) + '-01').from;
  const to = new Date(Date.UTC(year + 1, 0, 1) - 5 * 3600000);
  const filter = { date: { $gte: from, $lt: to } };
  if (query.includeInactive !== 'true') filter.isActive = true;
  const rows = await EmployeeHoliday.find(filter).sort({ date: 1, name: 1 }).limit(500).lean();
  return {
    year,
    holidays: rows.map((row) => ({
      id: row._id, date: R.pktDateKey(row.date), name: row.name,
      kind: row.kind, isActive: row.isActive, note: row.note || '',
    })),
    canCreate: canAll(ctx, 'workCalendar', 'create'),
    canEdit: canAll(ctx, 'workCalendar', 'edit'),
  };
}

async function createHoliday(ctx, body) {
  requireAll(ctx, 'workCalendar', 'create', 'Holiday management requires all-employee calendar access.');
  const date = dayForQuery(body.date);
  return withTx(async (session) => {
    const [holiday] = await EmployeeHoliday.create([{
      date, name: body.name, kind: body.kind || 'Public',
      isActive: body.isActive !== false, note: body.note || '',
      createdBy: ctx.user._id, updatedBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_holiday.created', module: 'workCalendar',
      recordId: holiday._id,
      newValue: { date: body.date, name: holiday.name, kind: holiday.kind, isActive: holiday.isActive },
    }, session);
    return { holiday: { id: holiday._id, date: body.date, name: holiday.name, kind: holiday.kind, isActive: holiday.isActive, note: holiday.note } };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('A holiday is already registered on this date. Edit the existing calendar entry instead.');
    throw error;
  });
}

async function updateHoliday(ctx, holidayId, body) {
  requireAll(ctx, 'workCalendar', 'edit', 'Holiday updates require all-employee calendar edit access.');
  return withTx(async (session) => {
    const holiday = await EmployeeHoliday.findById(holidayId).session(session);
    if (!holiday) throw E.notFound('Holiday not found.');
    const before = { date: R.pktDateKey(holiday.date), name: holiday.name, kind: holiday.kind, isActive: holiday.isActive, note: holiday.note || '' };
    if (body.date !== undefined) holiday.date = dayForQuery(body.date);
    if (body.name !== undefined) holiday.name = body.name;
    if (body.kind !== undefined) holiday.kind = body.kind;
    if (body.isActive !== undefined) holiday.isActive = body.isActive;
    if (body.note !== undefined) holiday.note = body.note;
    holiday.updatedBy = ctx.user._id;
    await holiday.save({ session });
    const after = { date: R.pktDateKey(holiday.date), name: holiday.name, kind: holiday.kind, isActive: holiday.isActive, note: holiday.note || '' };
    await audit(ctx, { action: 'employee_holiday.updated', module: 'workCalendar', recordId: holiday._id, oldValue: before, newValue: after }, session);
    return { holiday: { id: holiday._id, ...after } };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('Another holiday already uses that date.');
    throw error;
  });
}

async function listShiftSchedules(ctx, query = {}) {
  const staffId = scopedStaff(ctx, 'shiftSchedules', 'view', query.staffId);
  const range = rangeForQuery(query.period);
  const filter = {
    effectiveFrom: { $lt: range.to },
    $or: [{ effectiveTo: null }, { effectiveTo: { $gte: range.from } }],
    ...(staffId ? { staffId } : {}),
  };
  const [assignments, shifts, employees] = await Promise.all([
    EmployeeShiftAssignment.find(filter).populate('staffId', 'name jobTitle').populate('shiftId', 'name daysOfWeek startTime endTime breakMinutes graceMinutes timezone isActive').sort({ effectiveFrom: -1 }).limit(1000).lean(),
    canAll(ctx, 'shiftSchedules', 'view') ? EmployeeShift.find({}).sort({ name: 1 }).limit(200).lean() : [],
    canAll(ctx, 'shiftSchedules', 'view') ? Staff.find({ isDeleted: false, status: 'Active' }).select('name jobTitle').sort({ name: 1 }).limit(1000).lean() : [],
  ]);
  return {
    period: query.period || currentPeriod(),
    assignments: assignments.map((row) => ({
      id: row._id, staffId: row.staffId?._id || row.staffId,
      staffName: row.staffId?.name || '', jobTitle: row.staffId?.jobTitle || '',
      shiftId: row.shiftId?._id || row.shiftId, shiftName: row.shiftId?.name || '',
      daysOfWeek: row.shiftId?.daysOfWeek || [],
      startTime: row.shiftId?.startTime || '', endTime: row.shiftId?.endTime || '',
      breakMinutes: row.shiftId?.breakMinutes || 0, graceMinutes: row.shiftId?.graceMinutes || 0,
      effectiveFrom: R.pktDateKey(row.effectiveFrom),
      effectiveTo: row.effectiveTo ? R.pktDateKey(row.effectiveTo) : null,
      note: row.note || '',
    })),
    shifts: shifts.map((row) => ({
      id: row._id, name: row.name, daysOfWeek: row.daysOfWeek,
      startTime: row.startTime, endTime: row.endTime,
      breakMinutes: row.breakMinutes, graceMinutes: row.graceMinutes,
      timezone: row.timezone, isActive: row.isActive,
    })),
    employees: employees.map((row) => ({ id: row._id, name: row.name, jobTitle: row.jobTitle || '' })),
    canManage: canAll(ctx, 'shiftSchedules', 'create') || canAll(ctx, 'shiftSchedules', 'edit'),
  };
}

async function createShift(ctx, body) {
  requireAll(ctx, 'shiftSchedules', 'create', 'Shift setup requires all-employee create access.');
  if (body.startTime === body.endTime) throw E.badRequest('Shift start and end times must differ.');
  return withTx(async (session) => {
    const [shift] = await EmployeeShift.create([{
      name: body.name, daysOfWeek: [...new Set(body.daysOfWeek)].sort((a, b) => a - b),
      startTime: body.startTime, endTime: body.endTime,
      breakMinutes: body.breakMinutes || 0, graceMinutes: body.graceMinutes || 0,
      timezone: 'Asia/Karachi', isActive: body.isActive !== false,
      createdBy: ctx.user._id, updatedBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_shift.created', module: 'shiftSchedules',
      recordId: shift._id, newValue: { name: shift.name, daysOfWeek: shift.daysOfWeek, startTime: shift.startTime, endTime: shift.endTime, breakMinutes: shift.breakMinutes, graceMinutes: shift.graceMinutes },
    }, session);
    return { shift: { id: shift._id, name: shift.name, daysOfWeek: shift.daysOfWeek, startTime: shift.startTime, endTime: shift.endTime, breakMinutes: shift.breakMinutes, graceMinutes: shift.graceMinutes, timezone: shift.timezone, isActive: shift.isActive } };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('A shift template with this name already exists.');
    throw error;
  });
}

async function assignShift(ctx, body) {
  requireAll(ctx, 'shiftSchedules', 'edit', 'Shift assignments require all-employee edit access.');
  const fromDate = dayForQuery(body.effectiveFrom);
  const toDate = body.effectiveTo ? dayForQuery(body.effectiveTo) : new Date('9999-12-31T18:59:59.999Z');
  if (toDate < fromDate) throw E.badRequest('Shift end date must not be before its start date.');
  const staff = await Staff.findOne({ _id: body.staffId, isDeleted: false, status: 'Active' }).select('_id').lean();
  if (!staff) throw E.badRequest('Select an active employee.');
  const shift = await EmployeeShift.findOne({ _id: body.shiftId, isActive: true }).select('_id name').lean();
  if (!shift) throw E.badRequest('Select an active shift template.');
  return withTx(async (session) => {
    await Staff.updateOne({ _id: body.staffId }, { $inc: { leaveApprovalVersion: 1 } }, { session });
    const prior = await EmployeeShiftAssignment.find({
      staffId: body.staffId,
      effectiveFrom: { $lte: toDate },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: fromDate } }],
    }).session(session).lean();
    if (prior.length) throw E.conflict('This employee already has a shift assignment that overlaps the selected dates. End the previous assignment first.');
    const [assignment] = await EmployeeShiftAssignment.create([{
      staffId: body.staffId, shiftId: body.shiftId,
      effectiveFrom: fromDate,
      effectiveTo: body.effectiveTo ? toDate : null,
      note: body.note || '', createdBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_shift.assigned', module: 'shiftSchedules',
      recordId: assignment._id,
      newValue: { staffId: body.staffId, shiftId: body.shiftId, shiftName: shift.name, effectiveFrom: body.effectiveFrom, effectiveTo: body.effectiveTo || null },
    }, session);
    return { assignment: { id: assignment._id, staffId: body.staffId, shiftId: body.shiftId, shiftName: shift.name, effectiveFrom: body.effectiveFrom, effectiveTo: body.effectiveTo || null } };
  });
}

async function updateShiftAssignment(ctx, assignmentId, body) {
  requireAll(ctx, 'shiftSchedules', 'edit', 'Shift assignment updates require all-employee edit access.');
  const effectiveTo = dayForQuery(body.effectiveTo);
  return withTx(async (session) => {
    const initial = await EmployeeShiftAssignment.findById(assignmentId).session(session);
    if (!initial) throw E.notFound('Shift assignment not found.');
    // Serialize end-date edits with new assignments for this employee. Re-read after the
    // employee-row write so a concurrent change is checked against the latest assignment.
    const locked = await Staff.updateOne(
      { _id: initial.staffId },
      { $inc: { leaveApprovalVersion: 1 } },
      { session },
    );
    if ((locked.matchedCount ?? locked.n) !== 1) throw E.notFound('Employee not found.');
    const assignment = await EmployeeShiftAssignment.findById(assignmentId).session(session);
    if (!assignment) throw E.notFound('Shift assignment not found.');
    if (effectiveTo < assignment.effectiveFrom) throw E.badRequest('Shift end date must not be before its start date.');
    const overlap = await EmployeeShiftAssignment.findOne({
      _id: { $ne: assignment._id }, staffId: assignment.staffId,
      effectiveFrom: { $lte: effectiveTo },
      $or: [{ effectiveTo: null }, { effectiveTo: { $gte: assignment.effectiveFrom } }],
    }).session(session).lean();
    if (overlap) throw E.conflict('This change would overlap another shift assignment for the employee.');
    const before = {
      effectiveFrom: R.pktDateKey(assignment.effectiveFrom),
      effectiveTo: assignment.effectiveTo ? R.pktDateKey(assignment.effectiveTo) : null,
      note: assignment.note || '',
    };
    assignment.effectiveTo = effectiveTo;
    if (body.note !== undefined) assignment.note = body.note;
    await assignment.save({ session });
    const after = {
      effectiveFrom: R.pktDateKey(assignment.effectiveFrom),
      effectiveTo: R.pktDateKey(assignment.effectiveTo),
      note: assignment.note || '',
    };
    await audit(ctx, {
      action: 'employee_shift.assignment_updated', module: 'shiftSchedules',
      recordId: assignment._id, oldValue: before, newValue: after,
    }, session);
    return { assignment: { id: assignment._id, ...after } };
  });
}

module.exports = {
  listAttendance, checkIn, checkOut, recordAttendance,
  listLeaveRequests, createLeaveRequest, reviewLeaveRequest, cancelLeaveRequest,
  listLeaveBalances, saveLeaveBalance, listHolidays, createHoliday, updateHoliday,
  listShiftSchedules, createShift, assignShift, updateShiftAssignment,
};
