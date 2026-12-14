const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const state = {
  staffRows: [],
  staffFilter: null,
  createdRoom: null,
  roomFindFilter: null,
  roomAccessFilter: null,
  defaultRoom: { _id: new mongoose.Types.ObjectId(), isDefault: true, name: 'AFSANA Team', members: [] },
  rooms: [],
};

const same = (a, b) => String(a || '') === String(b || '');
const matches = (staff, filter) => {
  if (filter._id?.$in) {
    if (!filter._id.$in.some((value) => same(staff._id, value))) return false;
  } else if (filter._id && !same(staff._id, filter._id)) {
    return false;
  }
  if (filter.isDeleted !== undefined && staff.isDeleted !== filter.isDeleted) return false;
  if (filter.status && staff.status !== filter.status) return false;
  return true;
};

const Staff = {
  find(filter = {}) {
    state.staffFilter = filter;
    const rows = state.staffRows.filter((staff) => matches(staff, filter));
    const query = {
      populate() { return this; },
      sort() { return this; },
      limit() { return this; },
      select() { return this; },
      lean: async () => rows,
    };
    return query;
  },
};
const roomMatches = (room, filter) => {
  if (filter.isDefault !== undefined && room.isDefault !== filter.isDefault) return false;
  if (filter._id && !same(room._id, filter._id)) return false;
  if (filter.members && !(room.members || []).some((memberId) => same(memberId, filter.members))) return false;
  return true;
};
const TeamRoom = {
  async create(doc) {
    state.createdRoom = { _id: new mongoose.Types.ObjectId(), ...doc };
    state.rooms.push(state.createdRoom);
    return state.createdRoom;
  },
  findOne(filter) {
    if (Object.keys(filter).length === 1 && filter.isDefault === true) {
      return Promise.resolve(state.defaultRoom);
    }
    state.roomAccessFilter = filter;
    return { lean: async () => state.rooms.find((room) => roomMatches(room, filter)) || null };
  },
  find(filter) {
    state.roomFindFilter = filter;
    return { sort() { return this; }, lean: async () => state.rooms.filter((room) => roomMatches(room, filter)) };
  },
  async updateOne(filter, update) {
    const room = state.rooms.find((candidate) => roomMatches(candidate, filter));
    if (!room) return { matchedCount: 0 };
    const additions = update.$addToSet?.members?.$each || (update.$addToSet?.members ? [update.$addToSet.members] : []);
    for (const memberId of additions) {
      if (!(room.members || []).some((existing) => same(existing, memberId))) room.members.push(memberId);
    }
    return { matchedCount: 1 };
  },
  async findById(roomId) {
    return state.rooms.find((room) => same(room._id, roomId)) || null;
  },
};
const TeamMessage = {
  find() {
    return {
      populate() { return this; },
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      lean: async () => [],
    };
  },
  countDocuments: async () => 0,
};

const stub = (relativePath, exports) => {
  const filename = require.resolve(path.join(ROOT, relativePath));
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
};

stub('database/models/index.js', { Staff, TeamRoom, TeamMessage });
stub('middleware/errors.js', {
  E: {
    forbidden: (message) => Object.assign(new Error(message), { status: 403 }),
    badRequest: (message) => Object.assign(new Error(message), { status: 400 }),
    notFound: (message) => Object.assign(new Error(message), { status: 404 }),
    conflict: (message) => Object.assign(new Error(message), { status: 409 }),
  },
});
stub('middleware/pagination.js', {
  paging: () => ({ page: 1, limit: 20, skip: 0 }),
  pageMeta: (total, page, limit) => ({ total, page, limit }),
  escapeRegex: (value) => value,
});
stub('services/tx.js', { withTx: async (fn) => fn({}) });
stub('services/audit.js', { audit: async () => {} });
stub('services/phone.js', { normalizePhone: (value) => value });
stub('services/employeeOpsPrivacy.js', {
  granted: () => true,
  canViewProfit: () => false,
  canViewCosts: () => false,
  visibleStockLines: (lines) => lines,
  visibleAgentPerformance: (rows) => rows,
});
stub('services/employeeOpsMath.js', { weightedAverageCost: () => 0 });
stub('services/agentCommissionService.js', { createForSaleCommission: async () => null });
stub('services/agentOperationsPeriodService.js', { assertPeriodOpen: async () => {} });
stub('services/agentCommissionRules.js', { periodForDate: () => '2026-12' });
stub('middleware/permissions.js', {
  resolve: ({ role }) => ({
    can: (module, action) => module === 'teamRoom' && action === 'view' && role?.allowTeamRoom !== false
      ? [{ kind: 'all', values: [] }]
      : null,
  }),
});

const Ops = require('../services/employeeOpsService');
const ownId = new mongoose.Types.ObjectId();
const otherId = new mongoose.Types.ObjectId();
state.rooms = [state.defaultRoom];
test.beforeEach(() => {
  state.staffRows = [];
  state.staffFilter = null;
  state.createdRoom = null;
  state.roomFindFilter = null;
  state.roomAccessFilter = null;
  state.defaultRoom.members = [];
  state.rooms = [state.defaultRoom];
});
const staffRow = (staffId, name, allowTeamRoom = true) => ({
  _id: staffId, name, status: 'Active', isDeleted: false,
  roleId: { name: 'Staff', allowTeamRoom },
});

const context = (scope, staff = { _id: ownId, name: 'Own employee' }) => ({
  user: { _id: new mongoose.Types.ObjectId() },
  staff,
  perms: {
    can: (module, action) => module === 'teamRoom' && action === 'create'
      ? [{ kind: scope, values: [] }]
      : null,
  },
});

test('assigned Team Room directory returns only the linked employee', async () => {
  state.staffRows = [staffRow(ownId, 'Own employee'), staffRow(otherId, 'Other employee')];
  const result = await Ops.listTeamDirectory(context('assigned'));
  assert.equal(String(state.staffFilter._id), String(ownId));
  assert.deepEqual(result.employees.map((employee) => employee.name), ['Own employee']);
});

test('all-scope directory shows every active employee and makes each selectable regardless of role-level view permission', async () => {
  state.staffRows = [staffRow(ownId, 'Enabled employee'), staffRow(otherId, 'View disabled employee', false)];
  const result = await Ops.listTeamDirectory(context('all'));
  assert.equal(state.staffFilter.status, 'Active');
  assert.deepEqual(result.employees.map((employee) => employee.name), ['Enabled employee', 'View disabled employee']);
  assert.deepEqual(result.employees.map((employee) => employee.canJoin), [true, true]);
  assert.equal(result.canManageAllRooms, true);
});

test('assigned-scope employee cannot add a different employee to a new Team Room', async () => {
  state.createdRoom = null;
  state.staffRows = [staffRow(ownId, 'Own employee'), staffRow(otherId, 'Other employee')];
  await assert.rejects(
    () => Ops.createTeamRoom(context('assigned'), { name: 'Private room', members: [String(otherId)] }),
    /assigned Team Room scope/i,
  );
  assert.equal(state.createdRoom, null);
});

test('all-scope owner can create a group with active employees even when their role has Team Room view disabled', async () => {
  state.staffRows = [staffRow(ownId, 'Owner'), staffRow(otherId, 'Employee without role-level view', false)];
  const result = await Ops.createTeamRoom(context('all'), { name: 'Operations', members: [String(otherId)] });
  assert.equal(result.room.members, 2);
  assert.deepEqual(state.createdRoom.members.map(String).sort(), [String(ownId), String(otherId)].sort());
});

test('owner can add an active employee to an existing group in one operation regardless of role-level view permission', async () => {
  const roomId = new mongoose.Types.ObjectId();
  state.rooms.push({ _id: roomId, name: 'Existing team', members: [ownId], isDefault: false });
  state.staffRows = [staffRow(otherId, 'Employee without role-level view', false)];
  const result = await Ops.addTeamRoomMembers(context('all'), roomId, { members: [String(otherId)] });
  const room = state.rooms.find((candidate) => same(candidate._id, roomId));
  assert.deepEqual(room.members.map(String).sort(), [String(ownId), String(otherId)].sort());
  assert.equal(result.room.members, 2);
});

test('added employee can read the existing group, while a non-member cannot', async () => {
  const roomId = new mongoose.Types.ObjectId();
  state.rooms.push({ _id: roomId, name: 'Private group', members: [otherId], isDefault: false });
  const memberContext = context('assigned');
  memberContext.staff = { _id: otherId, name: 'Member' };
  const result = await Ops.getRoomForMember(memberContext, roomId);
  assert.equal(String(result._id), String(roomId));
  await assert.rejects(
    () => Ops.getRoomForMember(context('assigned'), roomId),
    /not a member/i,
  );
});

test('Team Room list gives members their rooms and all-scope managers can see every existing group', async () => {
  state.staffRows = [staffRow(ownId, 'Owner'), staffRow(otherId, 'Other employee')];
  const memberResult = await Ops.listTeamRooms(context('assigned'));
  assert.deepEqual(state.roomFindFilter, { members: ownId });
  assert(memberResult.rooms.some((room) => room.isDefault));
  assert(memberResult.rooms[0].members >= 1);

  const otherRoom = { _id: new mongoose.Types.ObjectId(), name: 'Other group', members: [otherId], isDefault: false };
  state.rooms.push(otherRoom);
  const managerResult = await Ops.listTeamRooms(context('all'));
  assert.deepEqual(state.roomFindFilter, {});
  assert(managerResult.rooms.some((room) => String(room.id) === String(otherRoom._id)));
  assert(managerResult.rooms.every((room) => Array.isArray(room.memberIds)));
});

test('accounts without a linked active employee profile cannot list Team Rooms', async () => {
  await assert.rejects(
    () => Ops.listTeamRooms(context('all', null)),
    /active employee profile/i,
  );
});

test('accounts without a linked employee profile cannot post Team Room messages', async () => {
  await assert.rejects(
    () => Ops.postTeamMessage(context('all', null), state.defaultRoom._id, { kind: 'message', text: 'Hello' }),
    /employee profile/i,
  );
});
