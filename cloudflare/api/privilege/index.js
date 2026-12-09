'use strict';

const { createHandler } = require('../../../middleware/withApi');
const S = require('../../../validation/schemas');
const R = require('../../../services/purchaseRewardService');

const routes = [
  { method: 'GET', path: '/admin/summary', permission: ['coupons', 'view'], handler: ({ scopes, ctx }) => R.summaryAdmin(scopes, ctx.user._id) },
  { method: 'GET', path: '/admin/list', permission: ['coupons', 'view'], query: S.purchaseRewardAdminQuery, handler: ({ query, scopes, ctx }) => R.listAdmin(query, scopes, ctx.user._id) },
  { method: 'POST', path: '/admin/issue', permission: ['coupons', 'create'], body: S.purchaseRewardIssueBody, handler: ({ ctx, body, scopes }) => R.issueAdmin(ctx, body.orderNumber, scopes, ctx.user._id) },
  { method: 'POST', path: '/admin/:id/revoke', permission: ['coupons', 'edit'], body: S.purchaseRewardRevokeBody, handler: ({ ctx, params, body, scopes }) => R.revokeAdmin(ctx, params.id, body.reason, scopes, ctx.user._id) },
  {
    method: 'POST', path: '/activate/request', public: true,
    body: S.purchaseRewardRequestBody,
    rateLimit: { limit: 4, windowMs: 15 * 60 * 1000 },
    handler: ({ body }) => R.requestActivation(body),
  },
  {
    method: 'POST', path: '/activate/verify', public: true,
    body: S.purchaseRewardVerifyBody,
    rateLimit: { limit: 8, windowMs: 15 * 60 * 1000 },
    handler: ({ body }) => R.verifyActivation(body),
  },
];

exports.handler = createHandler('privilege', routes);
