const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../database/constants');
const defaultRoles = require('../database/seed/roleDefaults');

const roles = Object.fromEntries(defaultRoles(C).map((role) => [role.key, role]));
const grant = (roleKey, module) => roles[roleKey].grants.find((entry) => entry.module === module);

test('default staff receive self-scoped attendance, leave, leave-balance and shift access', () => {
  for (const module of ['employeeAttendance', 'leaveRequests', 'leaveBalances', 'shiftSchedules', 'teamRoom']) {
    const permission = grant('staff', module);
    assert.ok(permission, module + ' permission exists');
    assert.equal(permission.scope.kind, 'assigned');
    assert.deepEqual(permission.scope.values, []);
  }
  assert.deepEqual(grant('staff', 'employeeAttendance').actions, ['view', 'create']);
  assert.deepEqual(grant('staff', 'leaveRequests').actions, ['view', 'create']);
  assert.equal(grant('staff', 'leaveRequests').actions.includes('approve'), false);
});

test('default manager can handle attendance and approve leave without payroll approval access', () => {
  assert.equal(grant('manager', 'employeeAttendance').scope.kind, 'all');
  assert.deepEqual(grant('manager', 'employeeAttendance').actions, ['view', 'create', 'edit']);
  assert.ok(grant('manager', 'leaveRequests').actions.includes('approve'));
  assert.ok(grant('manager', 'leaveBalances').actions.includes('view'));
  assert.equal(grant('manager', 'employeePayroll'), undefined);
  assert.equal(grant('manager', 'refunds'), undefined);
});

test('first-time admin remains privileged for employee operations but not sensitive system setup', () => {
  assert.ok(grant('admin', 'employeePayroll').actions.includes('approve'));
  assert.equal(grant('admin', 'roles'), undefined);
  assert.equal(grant('owner', 'employeeAttendance'), undefined);
});

test('RBAC resolver preserves self-only scope and manager approval boundaries', () => {
  const { resolve } = require('../middleware/permissions');
  const staffPerms = resolve({ role: roles.staff, staff: { deniedFields: [] } });
  const managerPerms = resolve({ role: roles.manager, staff: { deniedFields: [] } });

  assert.deepEqual(staffPerms.can('employeeAttendance', 'view'), [
    { kind: 'assigned', values: [] },
  ]);
  assert.deepEqual(staffPerms.can('leaveRequests', 'create'), [
    { kind: 'assigned', values: [] },
  ]);
  assert.equal(staffPerms.can('leaveRequests', 'approve'), null);
  assert.deepEqual(managerPerms.can('leaveRequests', 'approve'), [
    { kind: 'all', values: [] },
  ]);
  assert.equal(managerPerms.can('employeePayroll', 'approve'), null);
});
