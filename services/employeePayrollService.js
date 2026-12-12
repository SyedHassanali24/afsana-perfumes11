const {
  EmployeeSalaryRule, EmployeePayrollRun, EmployeePayrollPayment, EmployeeLeaveRequest, Staff, Expense, nextNumber,
} = require('../database/models');
const { E } = require('../middleware/errors');
const { withTx } = require('./tx');
const { withIdempotency } = require('./idempotency');
const { audit } = require('./audit');
const { periodForDate } = require('./agentCommissionRules');
const { effectiveSalaryRange, payrollRunRange } = require('./employeePayrollPeriods');
const { roundMoney, calculatePayrollLine } = require('./employeePayrollRules');
const { overlapDays, daysInMonth, calculateUnpaidLeaveDeduction } = require('./employeeAttendanceRules');

const canAll = (ctx, action) => (ctx.perms.can('employeePayroll', action) || []).some((scope) => scope.kind === 'all');
const id = (value) => String(value || '');
const periodPattern = /^\d{4}-(0[1-9]|1[0-2])$/;

function requireAll(ctx, action) {
  if (!canAll(ctx, action)) throw E.forbidden('Fixed salary payroll requires all-employee access for this action.');
}

function lineTotals(line) {
  try { return calculatePayrollLine(line); }
  catch (error) { throw E.badRequest(error.message); }
}

function refreshRunTotals(run) {
  run.employeeCount = run.items.length;
  run.grossTotal = roundMoney(run.items.reduce((sum, item) => sum + Number(item.gross || 0), 0));
  run.deductionTotal = roundMoney(run.items.reduce((sum, item) => sum + Number(item.deductions || 0), 0));
  run.netTotal = roundMoney(run.items.reduce((sum, item) => sum + Number(item.netPay || 0), 0));
  run.paidTotal = roundMoney(run.items.reduce((sum, item) => sum + Number(item.paidAmount || 0), 0));
  // A zero-net draft line is marked Paid because nothing is payable, but that must
  // never approve/close the payroll run before an authorized approval action.
  if (run.status !== 'Draft') {
    const paidCount = run.items.filter((item) => item.paymentStatus === 'Paid').length;
    const anyPaid = run.items.some((item) => Number(item.paidAmount || 0) > 0);
    if (paidCount === run.items.length && run.items.length) run.status = 'Paid';
    else if (anyPaid) run.status = 'Partially Paid';
  }
  return run;
}

function shapeRun(run) {
  return {
    id: run._id, period: run.period, status: run.status, employeeCount: run.employeeCount,
    grossTotal: run.grossTotal, deductionTotal: run.deductionTotal, netTotal: run.netTotal,
    paidTotal: run.paidTotal, note: run.note || '', createdAt: run.createdAt,
    approvedAt: run.approvedAt || null,
    items: (run.items || []).map((item) => ({
      staffId: item.staffId, staffName: item.staffName, jobTitle: item.jobTitle || '',
      monthlySalary: item.monthlySalary, monthlyAllowance: item.monthlyAllowance || 0,
      additions: item.additions || 0,
      unpaidLeaveDays: item.unpaidLeaveDays || 0,
      unpaidLeaveDeduction: item.unpaidLeaveDeduction || 0,
      otherDeductions: item.otherDeductions ?? Math.max(0, Number(item.deductions || 0) - Number(item.unpaidLeaveDeduction || 0)),
      deductions: item.deductions || 0,
      gross: item.gross, netPay: item.netPay, paidAmount: item.paidAmount || 0,
      balance: roundMoney(item.netPay - (item.paidAmount || 0)),
      paymentStatus: item.paymentStatus, adjustmentNote: item.adjustmentNote || '',
    })),
  };
}

async function overview(ctx) {
  requireAll(ctx, 'view');
  const [rules, staff, runs] = await Promise.all([
    EmployeeSalaryRule.find({}).populate('staffId', 'name username jobTitle status').sort({ effectiveFrom: -1 }).limit(500).lean(),
    Staff.find({ isDeleted: false, status: 'Active' }).select('name username jobTitle').sort({ name: 1 }).limit(1000).lean(),
    EmployeePayrollRun.find({}).sort({ period: -1 }).limit(24).lean(),
  ]);
  return {
    canManage: ['create', 'edit', 'approve'].some((action) => canAll(ctx, action)),
    canApprove: canAll(ctx, 'approve'),
    rules: rules.map((rule) => ({
      id: rule._id, staffId: rule.staffId?._id || rule.staffId,
      staffName: rule.staffId?.name || 'Employee', username: rule.staffId?.username || '',
      jobTitle: rule.staffId?.jobTitle || '', monthlySalary: rule.monthlySalary,
      monthlyAllowance: rule.monthlyAllowance || 0, effectiveMonth: periodForDate(rule.effectiveFrom),
      effectiveTo: rule.effectiveTo || null,
      note: rule.note || '',
    })),
    staff: staff.map((row) => ({ id: row._id, name: row.name, username: row.username || '', jobTitle: row.jobTitle || '' })),
    runs: runs.map(shapeRun),
  };
}

async function createSalaryRule(ctx, body) {
  requireAll(ctx, 'create');
  const staff = await Staff.findOne({ _id: body.staffId, isDeleted: false, status: 'Active' }).select('name').lean();
  if (!staff) throw E.badRequest('Select an active employee.');
  let range;
  try { range = effectiveSalaryRange(body.effectiveMonth); }
  catch (error) { throw E.badRequest(error.message); }
  return withTx(async (session) => {
    const future = await EmployeeSalaryRule.findOne({
      staffId: body.staffId, effectiveFrom: { $gte: range.from },
    }).session(session).lean();
    if (future) throw E.conflict('A salary rule already starts in this month or a later month. Review the existing salary history first.');
    const openRule = await EmployeeSalaryRule.findOne({
      staffId: body.staffId, effectiveTo: null, effectiveFrom: { $lt: range.from },
    }).sort({ effectiveFrom: -1 }).session(session);
    if (openRule) {
      openRule.effectiveTo = new Date(range.from.getTime() - 1);
      openRule.updatedBy = ctx.user._id;
      await openRule.save({ session });
    }
    const [rule] = await EmployeeSalaryRule.create([{
      staffId: body.staffId, monthlySalary: roundMoney(body.monthlySalary),
      monthlyAllowance: roundMoney(body.monthlyAllowance || 0),
      effectiveFrom: range.from, effectiveTo: null, note: body.note || '',
      createdBy: ctx.user._id, updatedBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_payroll.salary_rule_created', module: 'employeePayroll',
      recordId: rule._id,
      newValue: { staffId: rule.staffId, monthlySalary: rule.monthlySalary, monthlyAllowance: rule.monthlyAllowance, effectiveMonth: body.effectiveMonth },
    }, session);
    return { rule: { id: rule._id, staffId: rule.staffId, staffName: staff.name, monthlySalary: rule.monthlySalary, monthlyAllowance: rule.monthlyAllowance, effectiveMonth: body.effectiveMonth } };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict('A salary rule already exists for this employee and effective month.');
    throw error;
  });
}

async function generateRun(ctx, period, body) {
  requireAll(ctx, 'create');
  let range;
  try { range = payrollRunRange(period); }
  catch (error) { throw E.badRequest(error.message); }
  return withTx(async (session) => {
    const existing = await EmployeePayrollRun.findOne({ period }).session(session);
    if (existing) throw E.conflict(`Payroll for ${period} already exists. Open the saved run instead of generating a duplicate.`);
    const [rules, employees] = await Promise.all([
      EmployeeSalaryRule.find({
        effectiveFrom: { $lte: range.from },
        $or: [{ effectiveTo: null }, { effectiveTo: { $gte: range.from } }],
      }).sort({ staffId: 1, effectiveFrom: -1 }).session(session).lean(),
      Staff.find({ isDeleted: false, status: 'Active' }).select('name jobTitle').session(session).lean(),
    ]);
    const employeeById = new Map(employees.map((employee) => [id(employee._id), employee]));
    const selected = new Map();
    for (const rule of rules) {
      const key = id(rule.staffId);
      if (!selected.has(key) && employeeById.has(key)) selected.set(key, rule);
    }
    if (!selected.size) throw E.conflict('No employee has an effective fixed-salary rule for this month. Add salary terms first.');
    const staffIds = [...selected.values()].map((rule) => rule.staffId);
    const unpaidLeaves = await EmployeeLeaveRequest.find({
      staffId: { $in: staffIds }, status: 'Approved', leaveType: 'Unpaid',
      fromDate: { $lt: range.to }, toDate: { $gte: range.from },
    }).session(session).lean();
    const unpaidDaysByStaff = new Map();
    for (const leave of unpaidLeaves) {
      const key = id(leave.staffId);
      unpaidDaysByStaff.set(key, (unpaidDaysByStaff.get(key) || 0) + overlapDays(leave.fromDate, leave.toDate, range));
    }
    const monthDays = daysInMonth(period);
    const items = [...selected.entries()].map(([staffId, rule]) => {
      const employee = employeeById.get(staffId);
      const unpaidLeaveDays = unpaidDaysByStaff.get(staffId) || 0;
      if (unpaidLeaveDays > monthDays) throw E.conflict('Approved unpaid leave exceeds the number of days in the payroll month.');
      const unpaidLeaveDeduction = calculateUnpaidLeaveDeduction(rule.monthlySalary, unpaidLeaveDays, period);
      const base = {
        staffId: rule.staffId, staffName: employee.name, jobTitle: employee.jobTitle || '',
        salaryRuleId: rule._id, monthlySalary: rule.monthlySalary,
        monthlyAllowance: rule.monthlyAllowance || 0, additions: 0,
        unpaidLeaveDays, unpaidLeaveDeduction, otherDeductions: 0,
        deductions: unpaidLeaveDeduction,
        paidAmount: 0, paymentStatus: 'Pending', adjustmentNote: '',
      };
      const totals = lineTotals(base);
      return { ...base, ...totals, paymentStatus: totals.netPay <= 0 ? 'Paid' : 'Pending' };
    }).sort((a, b) => a.staffName.localeCompare(b.staffName));
    const [run] = await EmployeePayrollRun.create([{
      period, status: 'Draft', items, employeeCount: items.length,
      grossTotal: roundMoney(items.reduce((sum, item) => sum + item.gross, 0)),
      deductionTotal: roundMoney(items.reduce((sum, item) => sum + item.deductions, 0)),
      netTotal: roundMoney(items.reduce((sum, item) => sum + item.netPay, 0)),
      paidTotal: 0, note: body.note || '', createdBy: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'employee_payroll.run_generated', module: 'employeePayroll', recordId: run._id,
      newValue: { period, employeeCount: run.employeeCount, grossTotal: run.grossTotal, netTotal: run.netTotal },
    }, session);
    return { run: shapeRun(run) };
  }).catch((error) => {
    if (error && error.code === 11000) throw E.conflict(`Payroll for ${period} already exists. Open the saved run instead of generating a duplicate.`);
    throw error;
  });
}

async function updateAdjustment(ctx, period, staffId, body) {
  requireAll(ctx, 'edit');
  return withTx(async (session) => {
    const run = await EmployeePayrollRun.findOne({ period }).session(session);
    if (!run) throw E.notFound('Payroll run not found.');
    if (run.status !== 'Draft') throw E.conflict('Adjustments are locked after payroll approval.');
    const item = run.items.find((row) => id(row.staffId) === id(staffId));
    if (!item) throw E.notFound('Employee is not included in this payroll run.');
    const unpaidLeaveDeduction = Number(item.unpaidLeaveDeduction || 0);
    const otherDeductions = Number(item.otherDeductions ?? Math.max(0, Number(item.deductions || 0) - unpaidLeaveDeduction));
    const oldValue = { additions: item.additions, unpaidLeaveDays: item.unpaidLeaveDays || 0, unpaidLeaveDeduction, otherDeductions, deductions: item.deductions, note: item.adjustmentNote };
    const next = {
      ...item.toObject(), additions: body.additions ?? item.additions,
      otherDeductions: body.deductions ?? otherDeductions,
      deductions: unpaidLeaveDeduction + (body.deductions ?? otherDeductions),
    };
    const totals = lineTotals(next);
    item.additions = next.additions;
    item.otherDeductions = next.otherDeductions;
    item.deductions = next.deductions;
    item.gross = totals.gross;
    item.netPay = totals.netPay;
    item.paymentStatus = totals.netPay <= 0 ? 'Paid' : 'Pending';
    item.adjustmentNote = body.note ?? item.adjustmentNote;
    refreshRunTotals(run);
    await run.save({ session });
    await audit(ctx, {
      action: 'employee_payroll.adjustment_updated', module: 'employeePayroll',
      recordId: run._id, oldValue: { staffId, ...oldValue },
      newValue: { staffId, additions: item.additions, deductions: item.deductions, note: item.adjustmentNote },
    }, session);
    return { run: shapeRun(run) };
  });
}

async function approveRun(ctx, period, body) {
  requireAll(ctx, 'approve');
  return withTx(async (session) => {
    const run = await EmployeePayrollRun.findOne({ period }).session(session);
    if (!run) throw E.notFound('Payroll run not found.');
    if (run.status !== 'Draft') throw E.conflict('Only a draft payroll run can be approved.');
    if (!run.items.length) throw E.conflict('There are no employees in this payroll run.');
    run.status = 'Approved';
    run.note = body.note ?? run.note;
    run.approvedBy = ctx.user._id;
    run.approvedAt = new Date();
    refreshRunTotals(run);
    await run.save({ session });
    await audit(ctx, {
      action: 'employee_payroll.run_approved', module: 'employeePayroll', recordId: run._id,
      newValue: { period, employeeCount: run.employeeCount, netTotal: run.netTotal, note: run.note },
    }, session);
    return { run: shapeRun(run) };
  });
}

async function recordPayment(ctx, period, body, requestKey) {
  requireAll(ctx, 'approve');
  return withIdempotency({ scope: 'employee-payroll:payment', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { period, body } }, async (session) => {
    const run = await EmployeePayrollRun.findOne({ period }).session(session);
    if (!run) throw E.notFound('Payroll run not found.');
    if (!['Approved', 'Partially Paid'].includes(run.status)) {
      throw E.conflict('Approve the payroll run before recording salary payments.');
    }
    const item = run.items.find((row) => id(row.staffId) === id(body.staffId));
    if (!item) throw E.notFound('Employee is not included in this payroll run.');
    const balance = roundMoney(item.netPay - item.paidAmount);
    if (body.amount > balance) throw E.badRequest('Payment cannot exceed the remaining salary balance.');
    const paymentNumber = await nextNumber('employee-payroll-payment', 'EPP', 6);
    const [payment] = await EmployeePayrollPayment.create([{
      paymentNumber, runId: run._id, staffId: item.staffId, period,
      amount: roundMoney(body.amount), method: body.method,
      reference: body.reference || '', note: body.note || '',
      paidBy: ctx.user._id, paidAt: new Date(),
    }], { session });
    // Post each actual disbursement as a salary expense in the same transaction.
    // Partial payments therefore appear in Finance only when they are recorded.
    await Expense.create([{
      category: 'Salaries', amount: payment.amount, date: payment.paidAt,
      description: `Payroll ${period} · ${item.staffName} · ${paymentNumber}`,
      createdBy: ctx.user._id, sourceType: 'employee_payroll', sourceId: payment._id,
    }], { session });
    item.paidAmount = roundMoney(item.paidAmount + payment.amount);
    item.paymentStatus = item.paidAmount >= item.netPay ? 'Paid' : item.paidAmount > 0 ? 'Partially Paid' : 'Pending';
    refreshRunTotals(run);
    await run.save({ session });
    await audit(ctx, {
      action: 'employee_payroll.payment_recorded', module: 'employeePayroll',
      recordId: payment._id,
      newValue: { paymentNumber, period, staffId: item.staffId, amount: payment.amount, method: payment.method, balance: roundMoney(item.netPay - item.paidAmount) },
    }, session);
    return {
      payment: { id: payment._id, paymentNumber, period, staffId: item.staffId, amount: payment.amount, method: payment.method, paidAt: payment.paidAt },
      run: shapeRun(run),
    };
  });
}

async function listPayments(ctx, period) {
  requireAll(ctx, 'view');
  const filter = period ? { period } : {};
  const rows = await EmployeePayrollPayment.find(filter).populate('staffId', 'name').sort({ paidAt: -1 }).limit(500).lean();
  return {
    payments: rows.map((row) => ({
      id: row._id, paymentNumber: row.paymentNumber, period: row.period,
      staffId: row.staffId?._id || row.staffId, staffName: row.staffId?.name || '',
      amount: row.amount, method: row.method, reference: row.reference || '',
      note: row.note || '', paidAt: row.paidAt,
    })),
  };
}

module.exports = { overview, createSalaryRule, generateRun, updateAdjustment, approveRun, recordPayment, listPayments };
