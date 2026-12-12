const { z, objectId, num } = require('./common');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month such as 2026-12.');
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date such as 2026-12-11.');

const attendanceQuery = z.object({
  period: period.optional(),
  staffId: objectId.optional(),
});
const leaveQuery = z.object({
  period: period.optional(),
  staffId: objectId.optional(),
  status: z.enum(['Pending', 'Approved', 'Rejected', 'Cancelled']).optional(),
});
const attendanceRecordBody = z.object({
  staffId: objectId,
  date: dateKey,
  status: z.enum(['Present', 'Late', 'Half Day', 'Absent', 'Remote']),
  note: z.string().trim().max(500).optional(),
});
const leaveCreateBody = z.object({
  leaveType: z.enum(['Annual', 'Sick', 'Casual', 'Unpaid', 'Other']),
  fromDate: dateKey,
  toDate: dateKey,
  reason: z.string().trim().min(5).max(500),
}).superRefine((value, ctx) => {
  if (value.toDate < value.fromDate) {
    ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'End date must not be before start date.' });
  }
  if (value.fromDate.slice(0, 4) !== value.toDate.slice(0, 4)) {
    ctx.addIssue({ code: 'custom', path: ['toDate'], message: 'Submit separate leave requests for different calendar years so yearly leave balances remain accurate.' });
  }
});
const leaveReviewBody = z.object({
  status: z.enum(['Approved', 'Rejected']),
  reviewNote: z.string().trim().max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.status === 'Rejected' && !value.reviewNote) {
    ctx.addIssue({ code: 'custom', path: ['reviewNote'], message: 'Add a short reason when rejecting leave.' });
  }
});
module.exports = { attendanceQuery, leaveQuery, attendanceRecordBody, leaveCreateBody, leaveReviewBody };

const year = num(z.number().int().min(2000).max(2200));
const leaveBalanceQuery = z.object({ year, staffId: objectId.optional() });
const leaveBalanceBody = z.object({
  staffId: objectId,
  year,
  leaveType: z.enum(['Annual', 'Sick', 'Casual']),
  entitlementDays: z.number().min(0).max(366),
  adjustmentDays: z.number().min(-366).max(366).default(0),
  note: z.string().trim().max(500).optional(),
});
const holidayQuery = z.object({ year, includeInactive: z.enum(['true', 'false']).optional() });
const holidayBody = z.object({
  date: dateKey,
  name: z.string().trim().min(2).max(120),
  kind: z.enum(['Public', 'Company', 'Optional']).default('Public'),
  note: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
});
const shiftQuery = z.object({ period: period.optional(), staffId: objectId.optional() });
const shiftBody = z.object({
  name: z.string().trim().min(2).max(80),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  breakMinutes: z.number().int().min(0).max(480).default(0),
  graceMinutes: z.number().int().min(0).max(240).default(0),
  isActive: z.boolean().optional(),
}).refine((v) => v.startTime !== v.endTime, { message: 'Shift start and end times must differ.', path: ['endTime'] });
const shiftAssignmentBody = z.object({
  staffId: objectId,
  shiftId: objectId,
  effectiveFrom: dateKey,
  effectiveTo: dateKey.optional(),
  note: z.string().trim().max(500).optional(),
}).superRefine((v, ctx) => {
  if (v.effectiveTo && v.effectiveTo < v.effectiveFrom) {
    ctx.addIssue({ code: 'custom', path: ['effectiveTo'], message: 'Shift end date must not be before its start date.' });
  }
});
const shiftAssignmentUpdateBody = z.object({
  effectiveTo: dateKey,
  note: z.string().trim().max(500).optional(),
});

module.exports = {
  attendanceQuery, leaveQuery, attendanceRecordBody, leaveCreateBody, leaveReviewBody,
  leaveBalanceQuery, leaveBalanceBody, holidayQuery, holidayBody, shiftQuery, shiftBody, shiftAssignmentBody, shiftAssignmentUpdateBody,
};
