'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('../middleware/permissions');

const grant = (module, actions, kind = 'all', values = []) => ({
  module, actions, scope: { kind, values },
});

test('per-staff allow-list narrows role permissions and analytics access independently', () => {
  const role = { grants: [
    grant('analytics', ['view']),
    grant('websiteAnalytics', ['view', 'export']),
    grant('salesAnalytics', ['view']),
  ] };
  const staff = { permissionGrants: [
    grant('websiteAnalytics', ['view']),
  ] };
  const perms = resolve({ role, staff });
  assert.ok(perms.can('websiteAnalytics', 'view'));
  assert.equal(perms.can('websiteAnalytics', 'export'), null);
  assert.equal(perms.can('salesAnalytics', 'view'), null);
  assert.equal(perms.can('analytics', 'view'), null);
});

test('an explicit empty per-staff allow-list denies inherited role permissions', () => {
  const role = { grants: [grant('products', ['view', 'edit'])] };
  const perms = resolve({ role, staff: { permissionGrants: [] } });
  assert.equal(perms.can('products', 'view'), null);
  assert.equal(perms.can('products', 'edit'), null);
});

test('legacy staff without permissionGrants keeps role inheritance', () => {
  const role = { grants: [grant('orders', ['view'])] };
  const perms = resolve({ role, staff: {} });
  assert.ok(perms.can('orders', 'view'));
});

test('staff scopes cannot broaden the role scope', () => {
  const role = { grants: [grant('employeeAttendance', ['view'], 'assigned')] };
  const broad = resolve({
    role,
    staff: { permissionGrants: [grant('employeeAttendance', ['view'], 'all')] },
  });
  assert.equal(broad.can('employeeAttendance', 'view'), null);

  const narrow = resolve({
    role,
    staff: { permissionGrants: [grant('employeeAttendance', ['view'], 'assigned')] },
  });
  assert.deepEqual(narrow.can('employeeAttendance', 'view'), [{ kind: 'assigned', values: [] }]);
});

test('active explicit deny overrides a per-staff allow-list grant', () => {
  const role = { grants: [grant('orders', ['view'])] };
  const staff = {
    permissionGrants: [grant('orders', ['view'])],
    overrides: [{ effect: 'deny', grant: grant('orders', ['view']) }],
  };
  const perms = resolve({ role, staff });
  assert.equal(perms.can('orders', 'view'), null);
});
