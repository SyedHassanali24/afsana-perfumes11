const { createHandler } = require('../../../middleware/withApi');
const { res } = require('../../../middleware/http');
const S = require('../../../validation/agentCommissions');
const C = require('../../../services/agentCommissionService');

const routes = [
  { method: 'GET', path: '/rules', permission: ['agentCommissions', 'view'], handler: ({ ctx }) => C.listRules(ctx) },
  { method: 'GET', path: '/product-profit-rules', permission: ['agentCommissions', 'view'], handler: ({ ctx }) => C.listProductProfitRules(ctx) },
  { method: 'PUT', path: '/product-profit-rules', permission: ['agentCommissions', 'edit'], body: S.productProfitRulesBody, reauth: true, handler: ({ ctx, body }) => C.saveProductProfitRules(ctx, body) },
  { method: 'POST', path: '/rules', permission: ['agentCommissions', 'create'], body: S.ruleBody, reauth: true,
    handler: async ({ ctx, body }) => res(201, await C.createRule(ctx, body)) },
  { method: 'PATCH', path: '/rules/:id', permission: ['agentCommissions', 'edit'], body: S.rulePatch, reauth: true,
    handler: ({ ctx, params, body }) => C.updateRule(ctx, params.id, body) },
  { method: 'GET', path: '/ledger', permission: ['agentCommissions', 'view'], query: S.listQuery,
    handler: ({ ctx, query }) => C.listLedger(ctx, query) },
  { method: 'GET', path: '/settlements', permission: ['agentCommissions', 'view'], query: S.listQuery,
    handler: ({ ctx, query }) => C.listSettlements(ctx, query) },
  { method: 'POST', path: '/settlements', permission: ['agentCommissions', 'approve'], body: S.settlementBody, reauth: true,
    handler: async ({ ctx, body, req }) => res(201, await C.settle(ctx, body, req.headers['idempotency-key'])) },
];
exports.handler = createHandler('agent-commissions', routes);
