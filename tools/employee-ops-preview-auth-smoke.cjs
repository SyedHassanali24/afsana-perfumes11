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
const testCustomerPhone = `0300${crypto.randomInt(1000000, 9999999)}`;
const testCustomerEmail = `preview.customer.${suffix}@example.invalid`;
const username = `preview.manager.${suffix}`;
const email = `${username}@example.invalid`;
const password = `Preview-${crypto.randomBytes(18).toString('base64url')}9A`;
const managerDeviceId = `preview-manager-device-${crypto.randomBytes(24).toString('hex')}`;
const ownerDeviceId = `preview-owner-device-${crypto.randomBytes(24).toString('hex')}`;
const uiStaffUsername = `preview.ui.${suffix}`;
const uiStaffName = `AFSANA Preview UI Staff ${suffix}`;
const uiStaffPassword = `Preview-UI-${crypto.randomBytes(18).toString('base64url')}9A`;
const uiStaffDeviceId = `preview-ui-staff-device-${crypto.randomBytes(24).toString('hex')}`;
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
let userId;
let staffId;
let permissionTestUserId;
let permissionTestStaffId;
let ownerUserId;
let ownerStaffId;
let testStockRequestId;
let testSaleId;
let testInfluencerRequestId;
let testInfluencerPartnerId;
let cookie;
let managerCookie;
let ownerCookie;

async function request(path, { method = 'GET', body, idempotencyKey } = {}) {
  const headers = { accept: 'application/json' };
  if (idempotencyKey) headers['idempotency-key'] = idempotencyKey;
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
  const error = result.data?.error || {};
  const details = Array.isArray(error.details) ? error.details : error.details ? [error.details] : [];
  const detailText = details.map((item) => typeof item === 'string' ? item : JSON.stringify(item)).join('; ');
  assert.equal(result.status, expected,
    `${label}: expected HTTP ${expected}, received ${result.status}; code=${error.code || 'unknown'}; message=${error.message || 'none'}${detailText ? `; details=${detailText}` : ''}`);
}

async function cleanup() {
  const uiStaffUser = await models.User.findOne({ username: uiStaffUsername }).select('_id');
  if (uiStaffUser) {
    const uiStaff = await models.Staff.findOne({ userId: uiStaffUser._id }).select('_id');
    if (uiStaff) {
      // Remove only records created for this disposable test identity. Raw collection
      // cleanup is intentional here because append-only movement middleware is tested
      // separately and this database is explicitly isolated Preview staging.
      await Promise.all([
        models.AgentSale.collection.deleteMany({ staffId: uiStaff._id }),
        models.AgentStockRequest.collection.deleteMany({ staffId: uiStaff._id }),
        models.AgentStock.collection.deleteMany({ staffId: uiStaff._id }),
        models.AgentStockMovement.collection.deleteMany({ staffId: uiStaff._id }),
        models.AffiliatePartnerRequest.collection.deleteMany({ staffId: uiStaff._id }),
      ]);
    }
    await Promise.all([
      models.Customer.deleteMany({ storeId: 'main', $or: [{ phone: testCustomerPhone }, { email: testCustomerEmail }] }),
      models.CustomerEmail.deleteMany({ email: testCustomerEmail, storeId: 'main' }),
    ]);
    if (testInfluencerPartnerId) {
      await models.AffiliatePartner.collection.updateOne(
        { _id: testInfluencerPartnerId },
        { $set: { isDeleted: true, isActive: false } },
      );
    }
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
    role.key === 'staff' && (role.grants || []).some((grant) => grant.module === 'dashboard' && (grant.actions || []).includes('view'))
  );
  assert.ok(targetRole, 'The ordinary Staff role with dashboard.view must be assignable');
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

  // Create a separate ordinary Staff account with inherited Staff role grants.
  // It is isolated to this preview run and disabled by cleanup() in finally.
  const uiStaffCreated = await request('/api/staff', {
    method: 'POST',
    body: {
      name: uiStaffName,
      username: uiStaffUsername,
      password: uiStaffPassword,
      roleId: targetRole.id,
      confirmPassword: ownerPassword,
    },
  });
  expectStatus(uiStaffCreated, 201, 'Create ordinary Staff self-service test account');
  assert.equal(uiStaffCreated.data.staff?.username, uiStaffUsername, 'Created self-service account must retain its test username');
  console.log('PASS: disposable ordinary Staff account created with inherited Staff role grants.');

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

    // Payroll screens were moved out of this workspace; verify the dedicated
    // Owner-only pages and the remaining Employee Operations workspace instead.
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
    assert.ok(ownerUiResponse && ownerUiResponse.status() < 400, 'Owner Employee Operations UI must load successfully');
    await ownerPage.getByRole('heading', { name: 'Employee Operations' }).waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.getByRole('button', { name: 'Attendance & leave', exact: true }).waitFor({ state: 'visible', timeout: 15000 });

    // Verify the dedicated Owner pages now used for profit settings, stock approval,
    // and influencer requests; these are not tabs in Employee Operations.
    await ownerPage.goto(baseUrl + '/admin/agent-profit-settings', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await ownerPage.getByRole('heading', { name: 'Staff Profit Settings', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.goto(baseUrl + '/admin/agent-stock-requests', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await ownerPage.getByRole('heading', { name: 'Staff Stock Requests', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.goto(baseUrl + '/admin/influencer-requests', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await ownerPage.getByRole('heading', { name: 'Influencer Requests', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await ownerPage.screenshot({ path: 'artifacts/employee-ops-authenticated-owner-pages.png', fullPage: true });
    assert.equal(pageErrors.length, 0, 'Owner Employee Operations and admin pages must not produce uncaught browser errors');
    await ownerContext.close();
    console.log('PASS: Owner browser session renders Employee Operations, Staff Profit Settings, Staff Stock Requests, and Influencer Requests.');

    // Restore role inheritance after the explicit-OFF editor check. The staff
    // creation screen intentionally starts with a blank allow-list; the live
    // dashboard acceptance needs the Staff role's normal own-stock/sales grants.
    const uiStaffUser = await models.User.findOne({ username: uiStaffUsername }).select('_id');
    assert.ok(uiStaffUser, 'UI-created ordinary Staff account must exist in isolated staging');
    await Promise.all([
      models.User.updateOne({ _id: uiStaffUser._id }, { $set: { mustChangePassword: false } }),
      models.Staff.updateOne({ userId: uiStaffUser._id }, { $unset: { permissionGrants: '' } }),
    ]);

    // Sign in as the created ordinary Staff account and verify simplified self-service routing.
    const staffLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: uiStaffUsername, password: uiStaffPassword, deviceId: uiStaffDeviceId, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' },
    });
    expectStatus(staffLogin, 200, 'Ordinary Staff login');
    cookie = (staffLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, /^afsana_staff=/, 'Staff login must issue the staff session cookie');
    const staffMe = await request('/api/auth/me');
    expectStatus(staffMe, 200, 'Authenticated ordinary Staff identity');
    assert.equal(staffMe.data.user?.role?.key, 'staff', 'Self-service test identity must be the ordinary Staff role');
    assert.ok(staffMe.data.user?.staffId, 'Ordinary Staff identity must have a linked staff profile');
    assert.equal(staffMe.data.mustChangePassword, false, 'Smoke-test Staff identity must not be blocked by first-login password change');
    const staffOverview = await request('/api/agent-operations/me/overview');
    expectStatus(staffOverview, 200, 'Ordinary Staff own dashboard overview');
    const staffCatalog = await request('/api/agent-operations/me/catalog');
    expectStatus(staffCatalog, 200, 'Ordinary Staff own catalogue');
    // End-to-end acceptance of the three self-service workflows. All records use
    // a disposable Staff identity and the isolated Preview database only.
    const staffSessionCookie = cookie;
    const testStaffId = staffMe.data.user.staffId;
    const testItemName = `AFSANA Preview Other Item ${suffix}`;
    const stockRequestResult = await request('/api/agent-operations/me/stock-requests', {
      method: 'POST',
      body: {
        lines: [{ kind: 'other', name: testItemName, quantity: 2 }],
        requestNote: 'Automated isolated Preview acceptance test.',
      },
    });
    expectStatus(stockRequestResult, 201, 'Staff Other stock request');
    testStockRequestId = stockRequestResult.data.request?.id;
    const requestedLine = stockRequestResult.data.request?.lines?.[0];
    assert.ok(testStockRequestId && requestedLine?.itemKey, 'Other stock request must return its request ID and generated item key');
    assert.equal(requestedLine.kind, 'other', 'Requested extra item must retain the Other item kind');

    cookie = ownerCookie;
    const adminStockQueue = await request('/api/agent-operations/stock-requests?status=Pending&limit=100');
    expectStatus(adminStockQueue, 200, 'Owner pending stock request queue');
    assert.ok((adminStockQueue.data.requests || []).some((row) => String(row.id) === String(testStockRequestId)), 'Owner must see the submitted Other request');

    cookie = managerCookie;
    const managerStockApproval = await request(`/api/agent-operations/stock-requests/${testStockRequestId}/review`, {
      method: 'PATCH',
      body: { decision: 'approve', costs: [{ itemKey: requestedLine.itemKey, unitCost: 125 }], confirmPassword: password },
    });
    expectStatus(managerStockApproval, 403, 'Manager stock-approval denial');

    cookie = ownerCookie;
    const stockApproval = await request(`/api/agent-operations/stock-requests/${testStockRequestId}/review`, {
      method: 'PATCH',
      body: {
        decision: 'approve',
        note: 'Preview acceptance test approval.',
        costs: [{ itemKey: requestedLine.itemKey, unitCost: 125 }],
        confirmPassword: ownerPassword,
      },
    });
    expectStatus(stockApproval, 200, 'Owner approval of Other stock request');
    const issuedStock = await models.AgentStock.findOne({ staffId: testStaffId, itemKey: requestedLine.itemKey }).lean();
    assert.ok(issuedStock, 'Approved Other item must be created in the requesting staff inventory');
    assert.equal(issuedStock.quantity, 2, 'Admin approval must issue the requested quantity');
    assert.equal(issuedStock.unitCost, 125, 'Admin approval must save the approved unit cost');
    console.log('PASS: Staff Other stock request, Manager approval denial, and Owner cost/stock approval.');

    cookie = staffSessionCookie;
    const offlineSale = await request('/api/agent-operations/me/sales', {
      method: 'POST',
      idempotencyKey: `preview-sale-${suffix}`,
      body: {
        customer: { name: 'Preview Test Customer', phone: testCustomerPhone, email: testCustomerEmail },
        saleType: 'deal',
        dealName: 'Preview Acceptance Bundle',
        lines: [{ itemKey: requestedLine.itemKey, quantity: 1, unitPrice: 500 }],
        amountReceived: 250,
      },
    });
    expectStatus(offlineSale, 201, 'Staff offline Deal sale');
    testSaleId = offlineSale.data.sale?.id;
    assert.ok(testSaleId && offlineSale.data.sale?.saleNumber, 'Offline sale must return a sale ID and number');
    assert.equal(offlineSale.data.sale.saleType, 'deal', 'Offline sale must retain Deal type');
    assert.equal(offlineSale.data.sale.dealName, 'Preview Acceptance Bundle', 'Offline sale must retain the Deal name');
    assert.equal(offlineSale.data.sale.revenue, 500, 'Offline sale revenue must equal quantity multiplied by unit price');
    assert.equal(offlineSale.data.sale.paymentStatus, 'Partially Paid', 'Partial payment must be represented accurately');
    const saleRecord = await models.AgentSale.findById(testSaleId).lean();
    assert.ok(saleRecord?.customerId, 'Offline sale must persist its linked Customer ID');
    const customerRecord = await models.Customer.findById(saleRecord.customerId).lean();
    const emailRecord = await models.CustomerEmail.findOne({ email: testCustomerEmail, storeId: 'main' }).lean();
    assert.ok(customerRecord, 'Offline sale must automatically create its Customer record');
    assert.equal(customerRecord.phone, require('../services/phone').normalizePhone(testCustomerPhone), 'Customer phone must use the normalized Pakistani format');
    assert.equal(String(saleRecord.customerId), String(customerRecord._id), 'Offline sale must be linked to the matching Customer');
    assert.equal(customerRecord.stats?.ordersCount, 1, 'Customer order count must include the staff sale');
    assert.ok(emailRecord, 'Optional staff-sale customer email must be archived separately');
    assert.equal(String(emailRecord.customerId), String(customerRecord._id), 'Customer email archive must link to the Customer record');
    assert.equal(emailRecord.consentStatus, 'not_consented', 'Staff sale must not subscribe the customer to marketing without consent');
    const remainingStock = await models.AgentStock.findOne({ staffId: testStaffId, itemKey: requestedLine.itemKey }).lean();
    assert.equal(remainingStock?.quantity, 1, 'Offline sale must consume one unit from that staff member inventory');
    const refreshedOverview = await request('/api/agent-operations/me/overview');
    expectStatus(refreshedOverview, 200, 'Staff overview after offline sale');
    assert.equal(refreshedOverview.data.overview?.sales, 1, 'Staff monthly overview must include the new offline sale');
    assert.equal(refreshedOverview.data.overview?.revenue, 500, 'Staff monthly overview must include sale revenue');
    assert.ok((refreshedOverview.data.stock || []).some((row) => row.itemKey === requestedLine.itemKey && row.quantity === 1), 'Staff own overview must show the consumed remaining stock');
    console.log('PASS: Offline Deal sale records partial payment, consumes inventory, and updates the staff monthly overview.');

    const influencerCode = `PVT_${suffix}`.toUpperCase();
    const influencerRequest = await request('/api/growth/requests', {
      method: 'POST',
      body: {
        influencerName: `Preview Influencer ${suffix}`,
        code: influencerCode,
        platform: 'instagram',
        handle: `@preview${suffix}`,
        profileUrl: `https://www.instagram.com/preview${suffix}/`,
        discountType: 'percentage',
        discountValue: 10,
        commissionType: 'percentage',
        commissionValue: 10,
        note: 'Automated isolated Preview acceptance test.',
      },
    });
    expectStatus(influencerRequest, 201, 'Staff influencer-code request');
    testInfluencerRequestId = influencerRequest.data.request?.id;
    assert.ok(testInfluencerRequestId, 'Influencer request must return an ID');
    assert.equal(influencerRequest.data.request.status, 'Pending', 'Influencer request must start Pending');
    assert.equal(influencerRequest.data.request.code, influencerCode, 'Requested code must be normalized and retained');
    const unapprovedPartner = await models.AffiliatePartner.findOne({ code: influencerCode, isDeleted: false }).lean();
    assert.equal(unapprovedPartner, null, 'Influencer code must not exist as an active partner before Admin approval');
    const mineRequests = await request('/api/growth/requests/mine');
    expectStatus(mineRequests, 200, 'Staff own influencer requests');
    assert.ok((mineRequests.data.requests || []).some((row) => String(row.id) === String(testInfluencerRequestId)), 'Staff must be able to see their own influencer request');

    cookie = managerCookie;
    const managerInfluencerApproval = await request(`/api/growth/admin/requests/${testInfluencerRequestId}/review`, {
      method: 'PATCH',
      body: { decision: 'approve', confirmPassword: password },
    });
    expectStatus(managerInfluencerApproval, 403, 'Manager influencer-approval denial');

    cookie = ownerCookie;
    const adminInfluencerQueue = await request('/api/growth/admin/requests');
    expectStatus(adminInfluencerQueue, 200, 'Owner influencer request queue');
    assert.ok((adminInfluencerQueue.data.requests || []).some((row) => String(row.id) === String(testInfluencerRequestId) && row.status === 'Pending'), 'Owner must see the pending influencer request');
    const influencerApproval = await request(`/api/growth/admin/requests/${testInfluencerRequestId}/review`, {
      method: 'PATCH',
      body: { decision: 'approve', note: 'Approved in isolated Preview acceptance test.', confirmPassword: ownerPassword },
    });
    expectStatus(influencerApproval, 200, 'Owner influencer-code approval');
    testInfluencerPartnerId = influencerApproval.data.partner?.id || influencerApproval.data.request?.partnerId;
    const approvedRequest = await models.AffiliatePartnerRequest.findById(testInfluencerRequestId).lean();
    const activePartner = await models.AffiliatePartner.findById(testInfluencerPartnerId).lean();
    assert.equal(approvedRequest?.status, 'Approved', 'Owner approval must update the request status');
    assert.ok(activePartner && activePartner.isActive === true && activePartner.code === influencerCode, 'Only Admin approval may create and activate the requested influencer code');
    console.log('PASS: Influencer code stays inactive while Pending, Manager cannot approve, and Owner approval activates it.');
    cookie = staffSessionCookie;


    const staffContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await staffContext.addCookies([{
      name: 'afsana_staff',
      value: cookie.slice('afsana_staff='.length),
      url: baseUrl,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);
    const staffPage = await staffContext.newPage();
    staffPage.on('pageerror', (error) => pageErrors.push({ role: 'staff', message: error.message }));
    const staffUiResponse = await staffPage.goto(baseUrl + '/admin/agent-operations', { waitUntil: 'domcontentloaded', timeout: 60000 });
    assert.ok(staffUiResponse && staffUiResponse.status() < 400, 'Staff self-service UI must load successfully');
    await staffPage.getByRole('heading', { name: 'My Dashboard', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    for (const name of ['My Inventory', 'Add Offline Sale', 'My Referral']) {
      await staffPage.getByRole('button', { name, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    }
    await staffPage.getByRole('button', { name: 'My Inventory', exact: true }).click();
    await staffPage.getByRole('heading', { name: 'My Inventory', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(pageErrors.length, 0, 'Ordinary Staff self-service UI must not produce uncaught browser errors');
    await staffPage.screenshot({ path: 'artifacts/employee-ops-authenticated-staff-mobile.png', fullPage: true });
    await staffContext.close();
    console.log('PASS: ordinary Staff login opens the mobile My Dashboard and My Inventory sections.');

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
