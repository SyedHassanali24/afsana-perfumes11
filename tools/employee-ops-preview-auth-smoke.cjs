'use strict';

(async () => {

// Creates one disposable Manager identity in the isolated Preview database,
// exercises authenticated routes, and removes every test record in finally.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { chromium } = require('playwright');
const models = require('../database/models');

const baseUrl = String(process.env.PREVIEW_URL || '').replace(/\/$/, '');
const mongoUri = process.env.MONGODB_URI;
const database = process.env.MONGODB_DB_NAME || 'afsana_preview_employee_ops';
if (!/^https:\/\/[a-f0-9]{8}-afsana-perfumes11\.eastwala12\.workers\.dev$/.test(baseUrl)) {
  throw new Error('Refusing authenticated smoke test outside a unique AFSANA Preview hostname.');
}
if (!mongoUri) throw new Error('MONGODB_URI is required for isolated Preview smoke tests.');
if (database !== 'afsana_preview_employee_ops') throw new Error('Refusing to use a non-preview database.');

const suffix = crypto.randomBytes(6).toString('hex');
const username = `preview.manager.${suffix}`;
const email = `${username}@example.invalid`;
const password = `Preview-${crypto.randomBytes(18).toString('base64url')}9A`;
const managerDeviceId = `preview-manager-device-${crypto.randomBytes(24).toString('hex')}`;
const ownerDeviceId = `preview-owner-device-${crypto.randomBytes(24).toString('hex')}`;
const uiStaffUsername = `preview.ui.${suffix}`;
const uiStaffName = `AFSANA Preview UI Staff ${suffix}`;
const uiStaffPassword = `Preview-UI-${crypto.randomBytes(18).toString('base64url')}9A`;
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
let userId;
let staffId;
let permissionTestUserId;
let permissionTestStaffId;
let ownerUserId;
let ownerStaffId;
let cookie;
let managerCookie;
let ownerCookie;

async function request(path, { method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (method !== 'GET' && method !== 'HEAD') headers['x-requested-with'] = 'afsana';
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${baseUrl}${path}`, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data, headers: response.headers };
}

function expectStatus(result, expected, label) {
  assert.equal(result.status, expected, `${label}: expected HTTP ${expected}, received ${result.status}; code=${result.data?.error?.code || 'unknown'}`);
}

async function cleanup() {
  const uiStaffUser = await models.User.findOne({ username: uiStaffUsername }).select('_id');
  if (uiStaffUser) {
    const uiStaff = await models.Staff.findOne({ userId: uiStaffUser._id }).select('_id');
    await models.Session.deleteMany({ userId: uiStaffUser._id });
    if (uiStaff) {
      await models.EmployeeAttendance.deleteMany({ staffId: uiStaff._id });
      await models.EmployeeLeaveRequest.deleteMany({ staffId: uiStaff._id });
      await models.EmployeeLeaveBalance.deleteMany({ staffId: uiStaff._id });
      await models.EmployeeShiftAssignment.deleteMany({ staffId: uiStaff._id });
      await models.Staff.updateOne({ _id: uiStaff._id }, { $set: { status: 'Disabled' } });
    }
    await models.User.updateOne({ _id: uiStaffUser._id }, { $set: { status: 'Disabled' }, $inc: { authVersion: 1 } });
  }
  if (userId) {
    await models.Session.deleteMany({ userId });
  }
  if (permissionTestUserId) await models.Session.deleteMany({ userId: permissionTestUserId });
  if (ownerUserId) await models.Session.deleteMany({ userId: ownerUserId });
  if (permissionTestStaffId) {
    await models.EmployeeAttendance.deleteMany({ staffId: permissionTestStaffId });
    await models.EmployeeLeaveRequest.deleteMany({ staffId: permissionTestStaffId });
    await models.EmployeeLeaveBalance.deleteMany({ staffId: permissionTestStaffId });
    await models.EmployeeShiftAssignment.deleteMany({ staffId: permissionTestStaffId });
    await models.Staff.updateOne({ _id: permissionTestStaffId }, { $set: { status: 'Disabled' } });
  }
  if (ownerStaffId) await models.Staff.updateOne({ _id: ownerStaffId }, { $set: { status: 'Disabled' } });
  if (ownerUserId) await models.User.updateOne({ _id: ownerUserId }, { $set: { status: 'Disabled' }, $inc: { authVersion: 1 } });
  if (permissionTestUserId) {
    await models.User.updateOne({ _id: permissionTestUserId }, { $set: { status: 'Disabled' }, $inc: { authVersion: 1 } });
  }
  if (staffId) {
    await models.EmployeeAttendance.deleteMany({ staffId });
    await models.EmployeeLeaveRequest.deleteMany({ staffId });
    await models.EmployeeLeaveBalance.deleteMany({ staffId });
    await models.EmployeeShiftAssignment.deleteMany({ staffId });
    // Keep the disabled identity/profile because auditLogs are append-only
    // and must retain a resolvable actor reference.
    await models.Staff.updateOne({ _id: staffId }, { $set: { status: 'Disabled' } });
  }
  if (userId) {
    await models.User.updateOne(
      { _id: userId },
      { $set: { status: 'Disabled' }, $inc: { authVersion: 1 } },
    );
  }
}

try {
  await mongoose.connect(mongoUri, { dbName: database, serverSelectionTimeoutMS: 15000 });
  const managerRole = await models.Role.findOne({ key: 'manager', isDeleted: false });
  assert.ok(managerRole, 'Manager role must exist in isolated staging');
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await models.User.create({
    kind: 'staff', email, username, passwordHash, status: 'Active',
    mustChangePassword: false, storeId: 'main',
  });
  userId = user._id;
  const staff = await models.Staff.create({
    userId, name: 'AFSANA Preview Test Manager', roleId: managerRole._id,
    status: 'Active', workingHours: { enabled: false }, storeId: 'main',
  });
  staffId = staff._id;

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email: username, password, deviceId: managerDeviceId, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' },
  });
  expectStatus(login, 200, 'Manager login');
  const setCookie = login.headers.get('set-cookie') || '';
  cookie = setCookie.split(';')[0];
  managerCookie = cookie;
  assert.match(cookie, /^afsana_staff=/, 'Login must issue the staff session cookie');

  const me = await request('/api/auth/me');
  expectStatus(me, 200, 'Authenticated identity');
  assert.equal(me.data.user?.role?.key, 'manager');

  // Use a disposable Owner actor for staff administration. Manager deliberately
  // lacks staff.view in production, so the permission editor must be tested with
  // the actual unrestricted administrator role rather than broadening Manager.
  const ownerRole = await models.Role.findOne({ key: 'owner', isDeleted: false });
  assert.ok(ownerRole && ownerRole.isUnrestricted, 'Unrestricted Owner role must exist in isolated staging');
  const ownerUsername = `preview.owner.${suffix}`;
  const ownerPassword = `Preview-Owner-${crypto.randomBytes(18).toString('base64url')}9A`;
  const owner = await models.User.create({
    kind: 'staff', email: `${ownerUsername}@example.invalid`, username: ownerUsername,
    passwordHash: await bcrypt.hash(ownerPassword, 12), status: 'Active',
    mustChangePassword: false, storeId: 'main',
    trustedDevices: [{ tokenHash: sha256(ownerDeviceId), expiresAt: new Date(Date.now() + 60 * 60 * 1000) }],
  });
  ownerUserId = owner._id;
  const ownerStaff = await models.Staff.create({
    userId: ownerUserId, name: 'AFSANA Preview Test Owner', roleId: ownerRole._id,
    status: 'Active', workingHours: { enabled: false }, storeId: 'main',
  });
  ownerStaffId = ownerStaff._id;
  const ownerLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: ownerUsername, password: ownerPassword, deviceId: ownerDeviceId, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' },
  });
  expectStatus(ownerLogin, 200, 'Owner login for permission acceptance');
  cookie = (ownerLogin.headers.get('set-cookie') || '').split(';')[0];
  ownerCookie = cookie;
  assert.match(cookie, /^afsana_staff=/, 'Owner login must issue the staff session cookie');
  const ownerMe = await request('/api/auth/me');
  expectStatus(ownerMe, 200, 'Authenticated Owner identity');
  assert.equal(ownerMe.data.user?.role?.key, 'owner');

  // Verify the permanent per-staff allow-list can be saved and read back through
  // the authenticated Owner API. The Manager role intentionally cannot administer staff.
  const assignable = await request('/api/staff/assignable-roles');
  expectStatus(assignable, 200, 'Assignable staff roles');
  const targetRole = (assignable.data.roles || []).find((role) =>
    (role.grants || []).some((grant) => grant.module === 'dashboard' && (grant.actions || []).includes('view'))
  );
  assert.ok(targetRole, 'An assignable subordinate role with dashboard.view must exist');
  const dashboardGrant = (targetRole.grants || []).find((grant) =>
    grant.module === 'dashboard' && (grant.actions || []).includes('view')
  );
  const permissionStaff = await request('/api/staff', {
    method: 'POST',
    body: {
      name: 'AFSANA Preview Permission Test',
      username: `preview.perm.${suffix}`,
      roleId: targetRole.id,
      permissionGrants: [{ module: 'dashboard', actions: ['view'], scope: dashboardGrant.scope || { kind: 'all', values: [] } }],
      confirmPassword: ownerPassword,
    },
  });
  expectStatus(permissionStaff, 201, 'Create permission test staff');
  permissionTestStaffId = permissionStaff.data.staff?.id;
  permissionTestUserId = permissionStaff.data.staff?.userId;
  assert.ok(permissionTestStaffId && permissionTestUserId, 'Created permission test staff must return staff and user IDs');
  const savedPermission = await request(`/api/staff/${permissionTestStaffId}`);
  expectStatus(savedPermission, 200, 'Read saved individual permission');
  assert.deepEqual(
    (savedPermission.data.staff.permissionGrants || []).map((grant) => ({ module: grant.module, actions: grant.actions })),
    [{ module: 'dashboard', actions: ['view'] }],
    'Individual allow-list must persist after create and reload',
  );
  const narrowed = await request(`/api/staff/${permissionTestStaffId}`, {
    method: 'PATCH',
    body: { permissionGrants: [], confirmPassword: ownerPassword },
  });
  expectStatus(narrowed, 200, 'Save explicit empty permission allow-list');
  const reloadedNarrowed = await request(`/api/staff/${permissionTestStaffId}`);
  expectStatus(reloadedNarrowed, 200, 'Reload explicit empty permission allow-list');
  assert.deepEqual(reloadedNarrowed.data.staff.permissionGrants, [], 'Explicit OFF state must persist after reload');
  console.log('PASS: per-staff permission ON and explicit OFF states persist across API save/reload using Owner access.');

  // Restore the Manager session for employee self-service and least-privilege checks.
  cookie = managerCookie;
  const checkIn = await request('/api/employee-attendance/attendance/check-in', { method: 'POST', body: {} });
  expectStatus(checkIn, 201, 'Attendance check-in');
  const checkOut = await request('/api/employee-attendance/attendance/check-out', { method: 'POST', body: {} });
  expectStatus(checkOut, 200, 'Attendance check-out');

  const from = new Date(Date.now() + 45 * 86400000);
  const to = new Date(from.getTime() + 86400000);
  const dateKey = (value) => value.toISOString().slice(0, 10);
  const leave = await request('/api/employee-attendance/leave', {
    method: 'POST',
    body: { leaveType: 'Unpaid', fromDate: dateKey(from), toDate: dateKey(to), reason: 'Isolated preview acceptance test' },
  });
  expectStatus(leave, 201, 'Leave request creation');

  const payroll = await request('/api/employee-payroll/overview');
  expectStatus(payroll, 403, 'Manager payroll access denial');

  // Exercise the real authenticated React admin UI with the disposable Manager session.
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addCookies([{
      name: 'afsana_staff',
      value: cookie.slice('afsana_staff='.length),
      url: baseUrl,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const uiResponse = await page.goto(baseUrl + '/admin/agent-operations', { waitUntil: 'domcontentloaded', timeout: 60000 });
    assert.ok(uiResponse && uiResponse.status() < 400, 'Agent Operations UI must load successfully');
    await page.getByRole('heading', { name: 'Employee Operations' }).waitFor({ state: 'visible', timeout: 20000 });
    const attendanceTab = page.getByRole('button', { name: 'Attendance & leave', exact: true });
    await attendanceTab.waitFor({ state: 'visible', timeout: 15000 });
    await attendanceTab.click();
    await page.getByRole('heading', { name: 'Attendance & leave', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(pageErrors.length, 0, 'Employee Operations UI must not produce uncaught browser errors');
    await page.screenshot({ path: 'artifacts/employee-ops-authenticated-manager.png', fullPage: true });
    await context.close();
    console.log('PASS: authenticated Manager browser session renders Employee Operations and Attendance & leave UI.');

    // Exercise privileged payroll and commissions screens with the disposable Owner.
    const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await ownerContext.addCookies([{
      name: 'afsana_staff',
      value: ownerCookie.slice('afsana_staff='.length),
      url: baseUrl,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);
    const ownerPage = await ownerContext.newPage();
    ownerPage.on('pageerror', (error) => pageErrors.push({ role: 'owner', message: error.message }));
    const ownerUiResponse = await ownerPage.goto(baseUrl + '/admin/agent-operations', { waitUntil: 'domcontentloaded', timeout: 60000 });
    assert.ok(ownerUiResponse && ownerUiResponse.status() < 400, 'Owner Agent Operations UI must load successfully');
    await ownerPage.getByRole('heading', { name: 'Employee Operations' }).waitFor({ state: 'visible', timeout: 20000 });
    // Exercise the real staff creation and permission-toggle UI with Owner access.
    await ownerPage.goto(baseUrl + '/admin/staff', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await ownerPage.getByRole('heading', { name: 'Staff & access', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.getByRole('button', { name: 'Add staff', exact: true }).click();
    const staffForm = ownerPage.locator('#staff-form');
    await staffForm.waitFor({ state: 'visible', timeout: 15000 });
    await staffForm.locator('select').first().locator('option').nth(1).waitFor({ state: 'attached', timeout: 15000 });
    const assignableRoles = await ownerPage.evaluate(async () => {
      const response = await fetch('/api/staff/assignable-roles', { credentials: 'include' });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error('Could not load assignable roles for staff-create smoke test.');
      return payload.data?.roles || payload.roles || [];
    });
    const dashboardRole = assignableRoles.find((role) =>
      (role.grants || []).some((grant) => grant.module === 'dashboard' && (grant.actions || []).includes('view'))
    );
    assert.ok(dashboardRole, 'A selectable role with dashboard.view must exist for the staff-create UI test');
    await staffForm.locator('select').first().selectOption(String(dashboardRole.id));
    const createDashboardView = ownerPage.getByRole('switch', { name: 'Dashboard: View', exact: true });
    await createDashboardView.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await createDashboardView.getAttribute('aria-checked'), 'false', 'New UI staff permission starts OFF');
    await createDashboardView.click();
    assert.equal(await createDashboardView.getAttribute('aria-checked'), 'true', 'Dashboard View can be switched ON in the staff editor');
    const staffInputs = staffForm.locator('input:not([type="checkbox"])');
    assert.equal(await staffInputs.count(), 4, 'Staff create form must expose four text-like inputs');
    await staffInputs.nth(0).fill(uiStaffName);
    await staffInputs.nth(1).fill(uiStaffUsername);
    await staffInputs.nth(3).fill(uiStaffPassword);
    assert.equal(await staffInputs.nth(0).inputValue(), uiStaffName, 'Full name input must retain the typed value');
    assert.equal(await staffInputs.nth(1).inputValue(), uiStaffUsername, 'Username input must retain the typed value');
    assert.equal(await staffInputs.nth(3).inputValue(), uiStaffPassword, 'Password input must retain the typed value');
    const createButtons = ownerPage.getByRole('button', { name: 'Add staff', exact: true });
    assert.ok(await createButtons.count() >= 2, 'Staff list and drawer footer must both expose the Add staff action');
    await createButtons.last().click();
    const confirmCreate = ownerPage.locator('form[role="dialog"][aria-label="Confirm new staff member"]');
    try {
      await confirmCreate.waitFor({ state: 'visible', timeout: 8000 });
    } catch (error) {
      const diagnostic = await ownerPage.locator('#staff-form').evaluate((form) => ({
        validity: form.checkValidity(),
        fields: [...form.querySelectorAll('input,select')].map((el) => ({ tag: el.tagName, type: el.type, id: el.id, value: el.value })),
        invalid: [...form.querySelectorAll(':invalid')].map((el) => ({
          tag: el.tagName, type: el.type, name: el.name, value: el.value,
          validationMessage: el.validationMessage, ariaLabel: el.getAttribute('aria-label'),
        })),
        visibleErrors: [...form.querySelectorAll('[role="alert"], .text-danger')].map((el) => el.innerText).filter(Boolean),
        formText: form.innerText.slice(0, 2500),
      }));
      await ownerPage.screenshot({ path: 'artifacts/employee-ops-staff-create-validation-failure.png', fullPage: true });
      throw new Error(`Staff create confirmation did not open. Form diagnostic: ${JSON.stringify(diagnostic)}. Original: ${error.message}`);
    }
    const createPassword = confirmCreate.locator('input[autocomplete="current-password"]');
    await createPassword.waitFor({ state: 'visible', timeout: 10000 });
    await createPassword.fill(ownerPassword);
    await confirmCreate.getByRole('button', { name: 'Add staff', exact: true }).click();
    await ownerPage.getByRole('status').filter({ hasText: 'Staff member added.' }).waitFor({ state: 'visible', timeout: 20000 });
    // The staff table is paginated oldest-first; search for the newly created
    // employee instead of assuming the newest row is on page one.
    await ownerPage.getByPlaceholder('Search name, username or email…').fill(uiStaffName);
    const uiStaffRow = ownerPage.locator('tbody tr').filter({ hasText: uiStaffName });
    await uiStaffRow.waitFor({ state: 'visible', timeout: 15000 });
    await uiStaffRow.click();
    await ownerPage.getByRole('button', { name: 'Edit', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    await ownerPage.getByRole('button', { name: 'Edit', exact: true }).click();
    const editDashboardView = ownerPage.getByRole('switch', { name: 'Dashboard: View', exact: true });
    await editDashboardView.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await editDashboardView.getAttribute('aria-checked'), 'true', 'Saved ON permission reloads in the staff editor');
    await editDashboardView.click();
    assert.equal(await editDashboardView.getAttribute('aria-checked'), 'false', 'Dashboard View can be switched OFF in the staff editor');
    await ownerPage.getByRole('button', { name: 'Save changes', exact: true }).click();
    const confirmChanges = ownerPage.locator('form[role="dialog"][aria-label="Confirm changes"]');
    await confirmChanges.waitFor({ state: 'visible', timeout: 15000 });
    const editPassword = confirmChanges.locator('input[autocomplete="current-password"]');
    await editPassword.waitFor({ state: 'visible', timeout: 10000 });
    await editPassword.fill(ownerPassword);
    await confirmChanges.getByRole('button', { name: 'Save', exact: true }).click();
    await ownerPage.getByRole('status').filter({ hasText: 'Changes saved.' }).waitFor({ state: 'visible', timeout: 20000 });
    // The detail drawer is still open and has reloaded via StaffList's version bump.
    await ownerPage.getByRole('button', { name: 'Edit', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    await ownerPage.getByRole('button', { name: 'Edit', exact: true }).click();
    const reloadedDashboardView = ownerPage.getByRole('switch', { name: 'Dashboard: View', exact: true });
    await reloadedDashboardView.waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await reloadedDashboardView.getAttribute('aria-checked'), 'false', 'Saved OFF permission persists after closing and reopening the editor');
    await ownerPage.screenshot({ path: 'artifacts/employee-ops-staff-permissions-ui.png', fullPage: true });
    console.log('PASS: Owner browser UI creates staff and persists individual permission ON/OFF through save and reload.');
    // Navigate away directly; the Staff page detail drawer unmounts with the route.
    // This avoids ambiguous "Close" controls shared by the admin shell and drawer.
    await ownerPage.goto(baseUrl + '/admin/agent-operations', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await ownerPage.getByRole('heading', { name: 'Employee Operations' }).waitFor({ state: 'visible', timeout: 20000 });
    const payrollTab = ownerPage.getByRole('button', { name: 'Fixed salary payroll', exact: true });
    await payrollTab.waitFor({ state: 'visible', timeout: 15000 });
    await payrollTab.click();
    await ownerPage.getByRole('heading', { name: 'Fixed salary payroll', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    const commissionsTab = ownerPage.getByRole('button', { name: 'Commissions & payroll', exact: true });
    await commissionsTab.waitFor({ state: 'visible', timeout: 15000 });
    await commissionsTab.click();
    await ownerPage.getByRole('heading', { name: 'Commissions & payroll', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(pageErrors.length, 0, 'Manager and Owner Employee Operations UI must not produce uncaught browser errors');
    await ownerPage.screenshot({ path: 'artifacts/employee-ops-authenticated-owner-payroll.png', fullPage: true });
    await ownerContext.close();
    console.log('PASS: authenticated Owner browser session renders Fixed salary payroll and Commissions & payroll UI.');
  } finally {
    await browser.close();
  }

  console.log('PASS: isolated Manager login and /api/auth/me.');
  console.log('PASS: authenticated attendance check-in and check-out.');
  console.log('PASS: authenticated unpaid leave request creation.');
  console.log('PASS: Manager is denied payroll access (HTTP 403).');
} finally {
  try { await cleanup(); }
  finally { await mongoose.disconnect().catch(() => {}); }
}

})().catch((error) => {
  console.error('Authenticated Preview smoke test failed:', error?.message || error);
  process.exitCode = 1;
});
