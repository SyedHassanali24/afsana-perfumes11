const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../database/constants');
const defaults = require('../database/seed/roleDefaults');
const { mergeMissingRoleDefaults } = require('../database/seed/mergeMissingRoleDefaults');

const byRole = Object.fromEntries(defaults(C).map((role) => [role.key, role]));

test('employee role upgrade appends only missing new modules and keeps existing grants unchanged', () => {
  const existing = [
    { module: 'orders', actions: ['view'], scope: { kind: 'assigned', values: [] } },
    { module: 'employeeAttendance', actions: ['view'], scope: { kind: 'assigned', values: [] } },
  ];
  const result = mergeMissingRoleDefaults(
    existing,
    byRole.manager.grants,
    ['employeeAttendance', 'leaveRequests', 'employeePayroll'],
  );
  assert.equal(result.grants[0], existing[0]);
  assert.equal(result.grants[1], existing[1]);
  assert.deepEqual(result.addedModules, ['leaveRequests']);
  assert.equal(result.grants.find((grant) => grant.module === 'leaveRequests').scope.kind, 'all');
});

test('staff role upgrade uses self-only scope for newly appended HR permissions', () => {
  const result = mergeMissingRoleDefaults(
    [],
    byRole.staff.grants,
    ['employeeAttendance', 'leaveRequests', 'leaveBalances', 'shiftSchedules'],
  );
  assert.deepEqual(result.addedModules, ['employeeAttendance', 'leaveRequests', 'leaveBalances', 'shiftSchedules']);
  for (const grant of result.grants) assert.equal(grant.scope.kind, 'assigned');
});

test('role upgrade does not append modules outside the explicit allowlist', () => {
  const result = mergeMissingRoleDefaults([], byRole.admin.grants, ['employeeAttendance']);
  assert.deepEqual(result.addedModules, ['employeeAttendance']);
  assert.equal(result.grants.length, 1);
});

test('a second migration preview is idempotent after first migration output', () => {
  const first = mergeMissingRoleDefaults([], byRole.manager.grants, ['employeeAttendance', 'leaveRequests']);
  const second = mergeMissingRoleDefaults(first.grants, byRole.manager.grants, ['employeeAttendance', 'leaveRequests']);
  assert.deepEqual(second.addedModules, []);
  assert.deepEqual(second.grants, first.grants);
});
