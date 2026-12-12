const test = require('node:test');
const assert = require('node:assert/strict');
const { staffIdentifierFilter } = require('../services/staffIdentifier');

test('staff identity matching normalizes and checks both email and username', () => {
  assert.deepEqual(staffIdentifierFilter('  Sales.Agent  '), {
    $or: [{ email: 'sales.agent' }, { username: 'sales.agent' }],
  });
});

test('staff identity matching accepts email addresses without changing their value', () => {
  assert.deepEqual(staffIdentifierFilter('  Staff@Example.com '), {
    $or: [{ email: 'staff@example.com' }, { username: 'staff@example.com' }],
  });
});
