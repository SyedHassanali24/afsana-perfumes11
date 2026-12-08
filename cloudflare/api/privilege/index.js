'use strict';

const { createHandler } = require('../../../middleware/withApi');
const S = require('../../../validation/schemas');
const R = require('../../../services/purchaseRewardService');

const routes = [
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
