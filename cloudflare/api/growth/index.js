const { createHandler } = require('../../../middleware/withApi');
const { res } = require('../../../middleware/http');
const S = require('../../../validation/schemas');
const A = require('../../../services/affiliateService');
const R = require('../../../validation/influencerRequests');

const routes = [
  { method: 'GET', path: '/admin/dashboard', permission: ['referrals', 'view'], handler: () => A.adminDashboard() },
  { method: 'GET', path: '/me', permission: ['dashboard', 'view'], handler: ({ ctx }) => A.myDashboard(ctx) },
  { method: 'GET', path: '/requests/mine', permission: ['dashboard', 'view'], handler: ({ ctx }) => A.listMyInfluencerRequests(ctx) },
  { method: 'POST', path: '/requests', permission: ['influencerRequests', 'create'], body: R.influencerRequestBody, handler: async ({ ctx, body }) => res(201, await A.createInfluencerRequest(ctx, body)) },
  { method: 'GET', path: '/admin/requests', permission: ['referrals', 'view'], handler: ({ ctx }) => A.listInfluencerRequests(ctx) },
  { method: 'PATCH', path: '/admin/requests/:id/review', permission: ['referrals', 'edit'], body: R.influencerRequestReviewBody, reauth: true, handler: ({ ctx, params, body }) => A.reviewInfluencerRequest(ctx, params.id, body) },
  { method: 'POST', path: '/admin/partners', permission: ['referrals', 'create'], body: S.referralPartnerBody, reauth: true, handler: async ({ ctx, body }) => res(201, await A.createInfluencer(ctx, body)) },
  { method: 'PATCH', path: '/admin/partners/:id', permission: ['referrals', 'edit'], body: S.referralPartnerPatch, reauth: true, handler: ({ ctx, params, body }) => A.updatePartner(ctx, params.id, body) },
];
exports.handler = createHandler('growth', routes);
