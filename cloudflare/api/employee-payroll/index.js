const { createHandler } = require('../../../middleware/withApi');
const { res } = require('../../../middleware/http');
const S = require('../../../validation/employeePayroll');
const P = require('../../../services/employeePayrollService');

const routes = [
  { method: 'GET', path: '/overview', permission: ['employeePayroll', 'view'],
    handler: ({ ctx }) => P.overview(ctx) },
  { method: 'GET', path: '/payments', permission: ['employeePayroll', 'view'], query: S.paymentsQuery,
    handler: ({ ctx, query }) => P.listPayments(ctx, query.period) },
  { method: 'POST', path: '/rules', permission: ['employeePayroll', 'create'], body: S.salaryRuleBody, reauth: true,
    handler: async ({ ctx, body }) => res(201, await P.createSalaryRule(ctx, body)) },
  { method: 'POST', path: '/runs/:period/generate', permission: ['employeePayroll', 'create'], body: S.runBody, reauth: true,
    handler: async ({ ctx, params, body }) => res(201, await P.generateRun(ctx, params.period, body)) },
  { method: 'PATCH', path: '/runs/:period/items/:staffId', permission: ['employeePayroll', 'edit'], body: S.adjustmentBody, reauth: true,
    handler: ({ ctx, params, body }) => P.updateAdjustment(ctx, params.period, params.staffId, body) },
  { method: 'POST', path: '/runs/:period/approve', permission: ['employeePayroll', 'approve'], body: S.runBody, reauth: true,
    handler: ({ ctx, params, body }) => P.approveRun(ctx, params.period, body) },
  { method: 'POST', path: '/runs/:period/payments', permission: ['employeePayroll', 'approve'], body: S.paymentBody, reauth: true,
    handler: async ({ ctx, params, body, req }) => res(201, await P.recordPayment(ctx, params.period, body, req.headers['idempotency-key'])) },
];
exports.handler = createHandler('employee-payroll', routes);
