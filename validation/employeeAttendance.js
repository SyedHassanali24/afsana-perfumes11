const { z, objectId } = require('./common');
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
