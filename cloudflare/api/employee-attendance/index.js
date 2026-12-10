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
];
exports.handler = createHandler('employee-attendance', routes);
