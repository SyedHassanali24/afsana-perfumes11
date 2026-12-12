const test = require('node:test');
const assert = require('node:assert/strict');
const { hasPermission, getAnalyticsAccess } = require('../services/analyticsAccess');

test('analytics permission checks require an actual non-empty grant scope', () => {
  const perms = { can: (module) => module === 'websiteAnalytics' ? [{ kind: 'all', values: [] }] : null };
  assert.equal(hasPermission(perms, 'websiteAnalytics'), true);
  assert.equal(hasPermission(perms, 'salesAnalytics'), false);
});

test('empty scopes and missing permission resolvers fail closed', () => {
  assert.equal(hasPermission({ can: () => [] }, 'websiteAnalytics'), false);
  assert.equal(hasPermission(null, 'websiteAnalytics'), false);
  assert.deepEqual(getAnalyticsAccess({ can: () => [] }), {
    website: false, sales: false, products: false, customers: false,
  });
});

test('analytics categories remain independently selectable', () => {
  const enabled = new Set(['salesAnalytics', 'customerAnalytics']);
  assert.deepEqual(getAnalyticsAccess({ can: (module) => enabled.has(module) ? [{ kind: 'all', values: [] }] : null }), {
    website: false, sales: true, products: false, customers: true,
  });
});
