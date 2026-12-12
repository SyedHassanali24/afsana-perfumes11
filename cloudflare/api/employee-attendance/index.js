const { createHandler } = require('../../../middleware/withApi');
const { res } = require('../../../middleware/http');
const S = require('../../../validation/employeeAttendance');
const A = require('../../../services/employeeAttendanceService');

const routes = [
  { method: 'GET', path: '/attendance', permission: ['employeeAttendance', 'view'], query: S.attendanceQuery,
    handler: ({ ctx, query }) => A.listAttendance(ctx, query) },
  { method: 'POST', path: '/attendance/check-in', permission: ['employeeAttendance', 'create'],
    handler: async ({ ctx }) => res(201, await A.checkIn(ctx)) },
  { method: 'POST', path: '/attendance/check-out', permission: ['employeeAttendance', 'create'],
    handler: ({ ctx }) => A.checkOut(ctx) },
  { method: 'POST', path: '/attendance/records', permission: ['employeeAttendance', 'edit'], body: S.attendanceRecordBody, reauth: true,
    handler: ({ ctx, body }) => A.recordAttendance(ctx, body) },
  { method: 'GET', path: '/leave', permission: ['leaveRequests', 'view'], query: S.leaveQuery,
    handler: ({ ctx, query }) => A.listLeaveRequests(ctx, query) },
  { method: 'POST', path: '/leave', permission: ['leaveRequests', 'create'], body: S.leaveCreateBody,
    handler: async ({ ctx, body }) => res(201, await A.createLeaveRequest(ctx, body)) },
  { method: 'PATCH', path: '/leave/:id/review', permission: ['leaveRequests', 'approve'], body: S.leaveReviewBody, reauth: true,
    handler: ({ ctx, params, body }) => A.reviewLeaveRequest(ctx, params.id, body) },
  { method: 'POST', path: '/leave/:id/cancel', permission: ['leaveRequests', 'create'],
    handler: ({ ctx, params }) => A.cancelLeaveRequest(ctx, params.id) },
  { method: 'GET', path: '/leave/balances', permission: ['leaveBalances', 'view'], query: S.leaveBalanceQuery,
    handler: ({ ctx, query }) => A.listLeaveBalances(ctx, query) },
  { method: 'PUT', path: '/leave/balances', permission: ['leaveBalances', 'edit'], body: S.leaveBalanceBody, reauth: true,
    handler: ({ ctx, body }) => A.saveLeaveBalance(ctx, body) },
  { method: 'GET', path: '/holidays', permission: ['workCalendar', 'view'], query: S.holidayQuery,
    handler: ({ ctx, query }) => A.listHolidays(ctx, query) },
  { method: 'POST', path: '/holidays', permission: ['workCalendar', 'create'], body: S.holidayBody, reauth: true,
    handler: async ({ ctx, body }) => res(201, await A.createHoliday(ctx, body)) },
  { method: 'PATCH', path: '/holidays/:id', permission: ['workCalendar', 'edit'], body: S.holidayBody.partial(), reauth: true,
    handler: ({ ctx, params, body }) => A.updateHoliday(ctx, params.id, body) },
  { method: 'GET', path: '/shifts', permission: ['shiftSchedules', 'view'], query: S.shiftQuery,
    handler: ({ ctx, query }) => A.listShiftSchedules(ctx, query) },
  { method: 'POST', path: '/shifts', permission: ['shiftSchedules', 'create'], body: S.shiftBody, reauth: true,
    handler: async ({ ctx, body }) => res(201, await A.createShift(ctx, body)) },
  { method: 'POST', path: '/shifts/assign', permission: ['shiftSchedules', 'edit'], body: S.shiftAssignmentBody, reauth: true,
    handler: async ({ ctx, body }) => res(201, await A.assignShift(ctx, body)) },
  { method: 'PATCH', path: '/shifts/assignments/:id', permission: ['shiftSchedules', 'edit'], body: S.shiftAssignmentUpdateBody, reauth: true,
    handler: ({ ctx, params, body }) => A.updateShiftAssignment(ctx, params.id, body) },
];
exports.handler = createHandler('employee-attendance', routes);
