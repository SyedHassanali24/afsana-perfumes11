const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('database index preflight covers the project unique indexes and employee operations', () => {
  const source = fs.readFileSync(path.join(__dirname, '../database/indexes/preflight.js'), 'utf8');
  const required = [
    'users.username', 'sessions.tokenHash', 'permissions.key', 'roles.key', 'staff.userId',
    'categories.slug', 'collections.slug', 'brands.slug', 'fragranceFamilies.slug',
    'bundles.productId', 'shipments.orderId', 'abandonedCarts.cartId', 'variants.productId', 'payments.orderId',
    'customerEmails.email/storeId', 'whatsAppRecipients.campaignId/phone',
    'offerLeads.email/storeId', 'offerLeads.phone/storeId', 'giftCards.code',
    'affiliatePartners.code/storeId', 'menus.key', 'pages.slug', 'emailTemplates.event',
    'purchaseRewards.orderId/storeId', 'employeeAttendance.store/staff/date',
    'employeePayrollRuns.store/period', 'agentCommissionEntries.store/sale',
    'agentCommissionRules.active.store/staff', 'franchiseStocks.store/franchise/itemKey', 'idempotencyRecords.store/actor/scope/key',
  ];
  for (const label of required) assert.ok(source.includes(label), 'missing unique-index preflight: ' + label);
  assert.ok(source.includes('oauthProviderDuplicatePipeline()'), 'OAuth array unique index is checked separately');
});

test('non-sparse unique index preflight checks missing and null keys too', () => {
  const source = fs.readFileSync(path.join(__dirname, '../database/indexes/preflight.js'), 'utf8');
  for (const label of ['sessions.tokenHash', 'permissions.key', 'roles.key', 'staff.userId', 'variants.productId', 'payments.orderId']) {
    const line = source.split('\n').find((entry) => entry.includes(`'${label}'`));
    assert.ok(line, 'missing non-sparse unique-index preflight: ' + label);
    assert.ok(line.endsWith(', {}],'), 'non-sparse unique index must include every document: ' + label);
  }
});

test('customer sparse compound index preflight includes rows with either indexed field', () => {
  const source = fs.readFileSync(path.join(__dirname, '../database/indexes/preflight.js'), 'utf8');
  const line = source.split('\n').find((entry) => entry.includes("'customers.phone/storeId'"));
  assert.ok(line, 'customer unique sparse compound index is checked');
  assert.match(line, /\$or:\s*\[\{ phone: \{ \$exists: true \} \}, \{ storeId: \{ \$exists: true \} \}\]/);
  assert.doesNotMatch(line, /\$type: 'string'|\$ne: ''/);
});


test('sparse unique index preflight includes explicit null and empty values', () => {
  const source = fs.readFileSync(path.join(__dirname, '../database/indexes/preflight.js'), 'utf8');
  for (const label of ['users.email', 'users.username', 'users.phone', 'orders.idempotencyKey', 'carts.customerId']) {
    const line = source.split('\n').find((entry) => entry.includes(`'${label}'`));
    assert.ok(line, 'missing sparse unique-index preflight: ' + label);
    assert.ok(line.includes('$exists: true'));
    assert.ok(!line.includes("$type: 'string'"));
    assert.ok(!line.includes("$ne: ''"));
    assert.ok(!line.includes('$ne: null'));
  }
});

test('database preflight never prints raw duplicate key values or OAuth identifiers', () => {
  const source = fs.readFileSync(path.join(__dirname, '../database/indexes/preflight.js'), 'utf8');
  assert.match(source, /conflictingDocumentCount: row\.count/);
  assert.match(source, /conflictingUserDocumentCount: row\.userIds\.length/);
  assert.doesNotMatch(source, /key:\s*row\._id/);
  assert.doesNotMatch(source, /console\.error\(JSON\.stringify\(\{[^}]*row\._id/);
});
