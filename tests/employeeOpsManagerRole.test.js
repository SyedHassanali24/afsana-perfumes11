const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../database/constants');
const defaultRoleGrants = require('../database/seed/roleDefaults');

const roles = defaultRoleGrants(C);
const manager = roles.find((role) => role.key === 'manager');

function actionsFor(module) {
  return manager.grants.find((grant) => grant.module === module)?.actions || [];
}

test('manager can manage attendance but cannot manually alter attendance records', () => {
  assert.deepEqual(actionsFor('employeeAttendance').sort(), ['create', 'edit', 'view']);
});

test('manager can review leave requests but cannot edit leave balances or payroll', () => {
  assert.deepEqual(actionsFor('leaveRequests').sort(), ['approve', 'create', 'view']);
  assert.deepEqual(actionsFor('leaveBalances'), ['view']);
  assert.deepEqual(actionsFor('employeePayroll'), []);
});

test('manager role is restricted and protects cost and profit fields', () => {
  assert.equal(manager.isUnrestricted, undefined);
  assert.equal(manager.level, C.ROLE_LEVEL.manager);
  assert.deepEqual(manager.deniedFields, ['product.costPrice', 'order.profit']);
});
