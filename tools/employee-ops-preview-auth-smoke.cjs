'use strict';

(async () => {

// Creates one disposable Manager identity in the isolated Preview database,
// exercises authenticated routes, and removes every test record in finally.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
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
let userId;
let staffId;
let cookie;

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
  if (userId) {
    await models.Session.deleteMany({ userId });
    // Audit records are generated during the smoke test and must be removed
    // with the disposable identity so the next read-only reference preflight
    // does not report intentionally retained test-user history as an orphan.
    await models.AuditLog.deleteMany({ userId });
  }
  if (staffId) {
    await models.EmployeeAttendance.deleteMany({ staffId });
    await models.EmployeeLeaveRequest.deleteMany({ staffId });
    await models.EmployeeLeaveBalance.deleteMany({ staffId });
    await models.EmployeeShiftAssignment.deleteMany({ staffId });
    await models.Staff.deleteMany({ _id: staffId });
  }
  if (userId) await models.User.deleteMany({ _id: userId });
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
    body: { email: username, password, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' },
  });
  expectStatus(login, 200, 'Manager login');
  const setCookie = login.headers.get('set-cookie') || '';
  cookie = setCookie.split(';')[0];
  assert.match(cookie, /^afsana_staff=/, 'Login must issue the staff session cookie');

  const me = await request('/api/auth/me');
  expectStatus(me, 200, 'Authenticated identity');
  assert.equal(me.data.user?.role?.key, 'manager');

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
