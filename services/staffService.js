const bcrypt = require('bcryptjs');
const { User, Staff, Role, Session, PermissionHistory } = require('../database/models');
const { E, ApiError } = require('../middleware/errors');
const { paging, pageMeta, escapeRegex } = require('../middleware/pagination');
const { withTx } = require('./tx');
const { audit } = require('./audit');
const { notifyAdmin } = require('./notificationService');
const R = require('./accessRules');
const { ensureStaffPartner } = require('./staffReferral');

const hash = (pw) => bcrypt.hash(pw, 12);
const revokeSessions = (userId, reason, session, exceptId) => Session.updateMany(
  { userId, revokedAt: { $exists: false }, ...(exceptId ? { _id: { $ne: exceptId } } : {}) },
  { $set: { revokedAt: new Date(), revokedReason: reason } }, session ? { session } : {});

const roleShape = (r) => r && ({ id: r._id, key: r.key, name: r.name, level: r.level, isUnrestricted: r.isUnrestricted, grants: r.grants || [] });
const shape = (s) => {
  const u = s.userId && (s.userId.email !== undefined || s.userId.username !== undefined || s.userId.phone !== undefined) ? s.userId : null; // populated user
  return {
    id: s._id, userId: u ? u._id : s.userId, name: s.name, username: u && u.username, avatarUrl: s.avatarUrl, phone: s.userId?.phone || s.phone, jobTitle: s.jobTitle, department: s.department, bio: s.bio, address: s.address, city: s.city, country: s.country, email: u && u.email, status: s.status,
    role: roleShape(s.roleId && s.roleId.key ? s.roleId : null), workingHours: s.workingHours, deniedFields: s.deniedFields || [], permissionGrants: s.permissionGrants === undefined ? undefined : s.permissionGrants,
    lastLoginAt: u && u.lastLoginAt, mustChangePassword: !!(u && u.mustChangePassword), createdAt: s.createdAt,
  };
};
const populate = (q) => q.populate('userId', 'email username phone lastLoginAt mustChangePassword').populate('roleId', 'key name level isUnrestricted grants');

async function listStaff(q) {
  const { page, limit, skip } = paging(q);
  const filter = { isDeleted: false };
  if (q.status) filter.status = q.status;
  if (q.roleId) filter.roleId = q.roleId;
  if (q.q) {
    const r = new RegExp(escapeRegex(q.q), 'i');
    const users = await User.find({ kind: 'staff', $or: [{ email: r }, { username: r }] }).select('_id').limit(200);
    filter.$or = [{ name: r }, { userId: { $in: users.map((u) => u._id) } }];
  }
  const [rows, total] = await Promise.all([populate(Staff.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit)).lean(), Staff.countDocuments(filter)]);
  return { staff: rows.map(shape), pagination: pageMeta(total, page, limit) };
}

async function getStaff(id) {
  const s = await populate(Staff.findOne({ _id: id, isDeleted: false })).lean();
  if (!s) throw E.notFound('Staff member not found.');
  const now = new Date();
  const overrides = (s.overrides || []).map((o) => ({
    id: o._id, effect: o.effect, grant: o.grant, startsAt: o.startsAt, expiresAt: o.expiresAt, reason: o.reason,
    active: (!o.startsAt || o.startsAt <= now) && (!o.expiresAt || o.expiresAt > now),
  }));
  return { staff: { ...shape(s), overrides } };
}

async function assignableRoles(ctx) {
  const level = ctx.role.isUnrestricted ? { $lt: 100 } : { $lt: ctx.role.level };
  const rows = await Role.find({ isDeleted: false, isUnrestricted: false, level }).sort({ level: -1 }).select('key name level grants').lean();
  return { roles: rows.map((r) => ({ id: r._id, key: r.key, name: r.name, level: r.level, grants: r.grants || [] })) };
}

// The one guard every staff-changing action goes through.
async function loadManageable(ctx, id, { allowSelf = false } = {}) {
  const staff = await Staff.findOne({ _id: id, isDeleted: false });
  if (!staff) throw E.notFound('Staff member not found.');
  const role = await Role.findById(staff.roleId);
  if (!role) throw E.forbidden();
  const self = String(staff.userId) === String(ctx.user._id);
  if (self && !allowSelf) throw E.forbidden("You can't change your own access. Ask another admin.");
  if (!self) {
    if (role.isUnrestricted) throw E.forbidden('The Owner account cannot be changed here.');
    if (!R.canManageLevel(ctx.role, role.level)) throw E.forbidden('You can only manage staff below your own level.');
  }
  return { staff, role, self };
}
async function loadAssignableRole(ctx, roleId) {
  const role = await Role.findOne({ _id: roleId, isDeleted: false });
  if (!role) throw E.badRequest('Selected role no longer exists.');
  if (role.isUnrestricted) throw E.forbidden('The Owner role cannot be assigned.');
  if (!R.canManageLevel(ctx.role, role.level)) throw E.forbidden('You can only assign roles below your own level.');
  return role;
}

function validateStaffGrants(ctx, role, grants) {
  const normalized = (grants || []).map((g) => ({
    module: g.module,
    actions: [...new Set(g.actions || [])],
    scope: g.scope || { kind: 'all', values: [] },
  })).filter((g) => g.actions.length);
  for (const grant of normalized) {
    if (!R.grantCovered(role.grants || [], grant)) throw E.forbidden('Individual permissions must stay within the assigned role.');
  }
  if (R.missingGrants(ctx.perms, normalized).length) throw E.forbidden("You can't grant permissions or scopes you don't hold yourself.");
  return normalized;
}

async function createStaff(ctx, body) {
  const role = await loadAssignableRole(ctx, body.roleId);
  const permissionGrants = body.permissionGrants === undefined ? undefined : validateStaffGrants(ctx, role, body.permissionGrants);
  const email = String(body.email || '').trim().toLowerCase();
  if (email && await User.exists({ email })) throw E.conflict('A user with this email already exists.');
  const baseUsername = String(body.username || body.name).toLowerCase().replace(/[^a-z0-9._-]+/g, '.').replace(/^[._-]+|[._-]+$/g, '').slice(0, 30);
  let username = baseUsername.length >= 3 ? baseUsername : `afsana.${Date.now().toString(36)}`;
  for (let suffix = 2; await User.exists({ username }); suffix += 1) {
    const tail = `.${suffix}`;
    username = `${baseUsername.slice(0, 30 - tail.length)}${tail}`;
  }
  const generated = body.password ? null : R.generatePassword();
  const passwordHash = await hash(body.password || generated);
  const staffId = await withTx(async (session) => {
    const [user] = await User.create([{ kind: 'staff', ...(email ? { email } : {}), username, passwordHash, mustChangePassword: true, passwordChangedAt: new Date() }], { session });
    const [staff] = await Staff.create([{ userId: user._id, name: body.name, roleId: role._id, workingHours: body.workingHours, deniedFields: body.deniedFields || [], ...(permissionGrants === undefined ? {} : { permissionGrants }), createdBy: ctx.user._id }], { session });
    await PermissionHistory.create([{ staffId: staff._id, roleId: role._id, changedBy: ctx.user._id, change: 'role_assigned', after: { role: role.key } }], { session });
    await audit(ctx, { action: 'staff.created', module: 'staff', recordId: staff._id, newValue: { email: email || null, username, name: body.name, role: role.key } }, session);
    return staff._id;
  });
  const staffRecord = await Staff.findById(staffId).lean();
  if (staffRecord) {
    try { await ensureStaffPartner(staffRecord); }
    catch (error) { console.error('[afsana-referral-provisioning]', error?.message || error); }
  }
  return { ...(await getStaff(staffId)), tempPassword: generated }; // shown once by the UI
}

async function updateStaff(ctx, id, body) {
  const { staff, role, self } = await loadManageable(ctx, id, { allowSelf: true });
  const touchesAccess = ['roleId', 'status', 'workingHours', 'deniedFields', 'permissionGrants'].some((k) => body[k] !== undefined);
  if (self && touchesAccess) throw E.forbidden("You can't change your own access. Ask another admin.");
  const before = { permissionGrants: staff.permissionGrants === undefined ? null : staff.permissionGrants.map((g) => g.toObject ? g.toObject() : g), name: staff.name, username: (await User.findById(staff.userId).select('username'))?.username, role: role.key, status: staff.status, workingHours: staff.toObject().workingHours, deniedFields: [...staff.deniedFields] };
  let newRole = null;
  if (body.roleId && String(body.roleId) !== String(staff.roleId)) newRole = await loadAssignableRole(ctx, body.roleId);
  const effectiveRole = newRole || role;
  const nextPermissionGrants = body.permissionGrants === undefined ? undefined : validateStaffGrants(ctx, effectiveRole, body.permissionGrants);

  await withTx(async (session) => {
    const s = await Staff.findById(id).session(session);
    if (body.name !== undefined) s.name = body.name;
    if (body.username !== undefined) {
      const username = body.username.toLowerCase();
      if (await User.exists({ username, _id: { $ne: s.userId } })) throw E.conflict('This username is already in use.');
      await User.updateOne({ _id: s.userId }, { $set: { username } }, { session });
    }
    if (newRole) s.roleId = newRole._id;
    if (body.status !== undefined) s.status = body.status;
    if (body.workingHours !== undefined) s.workingHours = body.workingHours;
    if (body.deniedFields !== undefined) s.deniedFields = body.deniedFields;
    if (nextPermissionGrants !== undefined) s.permissionGrants = nextPermissionGrants;
    await s.save({ session });
    if (body.status !== undefined && body.status !== 'Active') {
      await User.updateOne({ _id: s.userId }, { $set: { status: body.status } }, { session });
      await revokeSessions(s.userId, `staff_${body.status.toLowerCase()}`, session);
    } else if (body.status === 'Active') {
      await User.updateOne({ _id: s.userId }, { $set: { status: 'Active' } }, { session });
    }
    const after = { permissionGrants: s.permissionGrants === undefined ? null : s.permissionGrants.map((g) => g.toObject ? g.toObject() : g), name: s.name, username: body.username !== undefined ? body.username : before.username, role: newRole ? newRole.key : role.key, status: s.status, workingHours: s.toObject().workingHours, deniedFields: [...s.deniedFields] };
    if (touchesAccess) await PermissionHistory.create([{ staffId: s._id, roleId: s.roleId, changedBy: ctx.user._id, change: newRole ? 'role_changed' : 'access_updated', before, after }], { session });
    await audit(ctx, { action: 'staff.updated', module: 'staff', recordId: s._id, oldValue: before, newValue: after }, session);
  });
  return getStaff(id);
}

async function resetPassword(ctx, id, { password } = {}) {
  const { staff } = await loadManageable(ctx, id);
  const generated = password ? null : R.generatePassword();
  const passwordHash = await hash(password || generated);
  await withTx(async (session) => {
    await User.updateOne({ _id: staff.userId }, { $set: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date(), failedLoginCount: 0 }, $unset: { lockedUntil: 1 } }, { session });
    await revokeSessions(staff.userId, 'password_reset', session);
    await audit(ctx, { action: 'staff.password_reset', module: 'staff', recordId: staff._id }, session);
  });
  return { tempPassword: generated };
}

async function removeStaff(ctx, id) {
  const { staff } = await loadManageable(ctx, id);
  await withTx(async (session) => {
    await Staff.updateOne({ _id: id }, { $set: { isDeleted: true, deletedAt: new Date(), deletedBy: ctx.user._id, status: 'Disabled' } }, { session });
    await User.updateOne({ _id: staff.userId }, { $set: { status: 'Disabled' } }, { session });
    await revokeSessions(staff.userId, 'staff_deleted', session);
    await audit(ctx, { action: 'staff.deleted', module: 'staff', recordId: id, oldValue: { name: staff.name } }, session);
  });
  return {};
}

// ---- temporary access / per-staff overrides ----
async function addOverride(ctx, id, body) {
  const { staff, role } = await loadManageable(ctx, id);
  const problem = R.validateWindow(body);
  if (problem) throw E.badRequest(problem);
  if ((staff.overrides || []).length >= 20) throw E.badRequest('Too many overrides on this account. Remove old ones first.');
  const grant = { module: body.module, actions: [...new Set(body.actions)], scope: body.scope || { kind: 'all', values: [] } };
  if (body.effect === 'allow' && R.missingGrants(ctx.perms, [grant]).length) throw E.forbidden("You can't grant access that you don't have yourself.");
  await withTx(async (session) => {
    const s = await Staff.findById(id).session(session);
    s.overrides.push({ effect: body.effect, grant, startsAt: body.startsAt, expiresAt: body.expiresAt, reason: body.reason, grantedBy: ctx.user._id });
    await s.save({ session });
    const entry = { effect: body.effect, grant, startsAt: body.startsAt, expiresAt: body.expiresAt, reason: body.reason };
    await PermissionHistory.create([{ staffId: s._id, roleId: role._id, changedBy: ctx.user._id, change: 'override_added', after: entry }], { session });
    await audit(ctx, { action: 'staff.override_added', module: 'temporaryAccess', recordId: s._id, newValue: entry }, session);
  });
  return getStaff(id);
}
async function removeOverride(ctx, id, overrideId) {
  const { role } = await loadManageable(ctx, id);
  await withTx(async (session) => {
    const s = await Staff.findById(id).session(session);
    const o = s.overrides.id(overrideId);
    if (!o) throw E.notFound('Override not found.');
    const before = o.toObject();
    s.overrides.pull(overrideId);
    await s.save({ session });
    await PermissionHistory.create([{ staffId: s._id, roleId: role._id, changedBy: ctx.user._id, change: 'override_removed', before }], { session });
    await audit(ctx, { action: 'staff.override_removed', module: 'temporaryAccess', recordId: s._id, oldValue: before }, session);
  });
  return getStaff(id);
}

// ---- own profile ----
async function updateOwnProfile(ctx, body) {
  const s = await Staff.findOne({ userId: ctx.user._id, isDeleted: false });
  if (!s) throw E.notFound('Staff profile not found.');
  if (body.name !== undefined) s.name = body.name;
  for (const k of ['avatarUrl','jobTitle','department','bio','address','city','country']) if (body[k] !== undefined) s[k] = body[k];
  await withTx(async (session) => {
    await s.save({ session });
    if (body.phone !== undefined) await User.updateOne({ _id: ctx.user._id }, { $set: { phone: body.phone } }, { session });
    await audit(ctx, { action: 'staff.profile_updated', module: 'staff', recordId: s._id, newValue: { name: s.name, avatarUrl: s.avatarUrl, phone: body.phone, jobTitle: s.jobTitle, department: s.department, bio: s.bio, address: s.address, city: s.city, country: s.country } }, session);
  });
  const result = await getStaff(s._id);
  await notifyAdmin({ type: 'profile_change', title: 'Staff profile updated', body: s.name, link: '/admin/staff', forPermission: 'staff.view' });
  return result;
}

// ---- sessions ----
async function listSessions(ctx, id) {
  const { staff } = await loadManageable(ctx, id);
  const s = await Staff.findOne({ _id: staff._id, isDeleted: false }).select('userId');
  if (!s) throw E.notFound('Staff member not found.');
  const rows = await Session.find({ userId: s.userId, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } }).sort({ lastActiveAt: -1 }).lean();
  return { sessions: rows.map((x) => ({ id: x._id, device: x.device, lastActiveAt: x.lastActiveAt, createdAt: x.createdAt })) };
}
async function revokeAllSessions(ctx, id) {
  const { staff } = await loadManageable(ctx, id);
  await revokeSessions(staff.userId, 'revoked_by_admin');
  await audit(ctx, { action: 'staff.sessions_revoked', module: 'sessions', recordId: staff._id });
  return {};
}

// ---- own password ----
async function changeOwnPassword(ctx, { currentPassword, newPassword }) {
  const u = await User.findById(ctx.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(currentPassword, u.passwordHash))) throw new ApiError(400, 'WRONG_PASSWORD', 'Current password is incorrect.');
  if (currentPassword === newPassword) throw E.badRequest('Choose a password different from the current one.');
  u.passwordHash = await hash(newPassword);
  u.passwordChangedAt = new Date();
  u.mustChangePassword = false;
  await u.save();
  await revokeSessions(u._id, 'password_changed', null, ctx.session._id); // keep this device signed in
  await audit(ctx, { action: 'auth.password_changed', module: 'security' });
  return {};
}

module.exports = { listStaff, getStaff, assignableRoles, createStaff, updateStaff, resetPassword, removeStaff, addOverride, removeOverride, listSessions, revokeAllSessions, changeOwnPassword, updateOwnProfile };
