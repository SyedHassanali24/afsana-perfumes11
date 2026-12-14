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
  defaultRoom: { _id: new mongoose.Types.ObjectId(), isDefault: true, members: [] },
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
const TeamRoom = {
  async create(doc) {
    state.createdRoom = { _id: new mongoose.Types.ObjectId(), ...doc };
    return state.createdRoom;
  },
  findOne(filter) {
    if (Object.keys(filter).length === 1 && filter.isDefault === true) {
      return Promise.resolve(state.defaultRoom);
    }
    state.roomAccessFilter = filter;
    return { lean: async () => state.defaultRoom };
  },
  find(filter) {
    state.roomFindFilter = filter;
    return { sort() { return this; }, lean: async () => [state.defaultRoom] };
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

test('all-scope Team Room directory shows active employees and marks members who still need view access', async () => {
  state.staffRows = [staffRow(ownId, 'Enabled employee'), staffRow(otherId, 'View disabled employee', false)];
  const result = await Ops.listTeamDirectory(context('all', null));
  assert.deepEqual(result.employees.map((employee) => employee.name), ['Enabled employee', 'View disabled employee']);
  assert.deepEqual(result.employees.map((employee) => employee.canJoin), [true, false]);
});

test('assigned-scope employee cannot add a different employee to a Team Room', async () => {
  state.createdRoom = null;
  state.staffRows = [staffRow(ownId, 'Own employee'), staffRow(otherId, 'Other employee')];
  await assert.rejects(
    () => Ops.createTeamRoom(context('assigned'), { name: 'Private room', members: [String(otherId)] }),
    /assigned Team Room scope/i,
  );
  assert.equal(state.createdRoom, null);
});

test('all-scope user may add active employees but cannot add employees without Team Room view access', async () => {
  state.createdRoom = null;
  state.staffRows = [staffRow(ownId, 'Own employee'), staffRow(otherId, 'Other employee', false)];
  await assert.rejects(
    () => Ops.createTeamRoom(context('all', null), { name: 'Operations', members: [String(ownId), String(otherId)] }),
    /employees with Team Room access/i,
  );
  assert.equal(state.createdRoom, null);
});

test('all-scope user can create a room with active employees who have Team Room access', async () => {
  state.createdRoom = null;
  state.staffRows = [staffRow(ownId, 'Own employee'), staffRow(otherId, 'Other employee')];
  const result = await Ops.createTeamRoom(context('all', null), { name: 'Operations', members: [String(ownId), String(otherId)] });
  assert.equal(result.room.members, 2);
  assert.deepEqual(state.createdRoom.members.map(String).sort(), [String(ownId), String(otherId)].sort());
});

test('accounts without a linked employee profile can list only the shared default room', async () => {
  state.roomFindFilter = null;
  const result = await Ops.listTeamRooms(context('all', null));
  assert.deepEqual(state.roomFindFilter, { isDefault: true });
  assert.equal(result.rooms.length, 1);
});

test('accounts without a linked employee profile cannot post Team Room messages', async () => {
  await assert.rejects(
    () => Ops.postTeamMessage(context('all', null), state.defaultRoom._id, { kind: 'message', text: 'Hello' }),
    /employee profile/i,
  );
});
