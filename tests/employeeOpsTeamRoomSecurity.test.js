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
  messageRows: [],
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
  if (filter.storeId && (staff.storeId || 'main') !== filter.storeId) return false;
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
  if (filter.$or && !filter.$or.some((part) => roomMatches(room, part))) return false;
  if (filter.isDefault !== undefined && room.isDefault !== filter.isDefault) return false;
  if (filter.isDirect && typeof filter.isDirect === 'object' && filter.isDirect.$ne !== undefined
    && Boolean(room.isDirect) === Boolean(filter.isDirect.$ne)) return false;
  if (filter.isDirect !== undefined && typeof filter.isDirect !== 'object' && room.isDirect !== filter.isDirect) return false;
  if (filter.directPairKey && room.directPairKey !== filter.directPairKey) return false;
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
    return {
      populate() { return this; },
      sort() { return this; },
      lean: async () => state.rooms.filter((room) => roomMatches(room, filter)).map((room) => ({
        ...room,
        members: (room.members || []).map((memberId) => state.staffRows.find((staff) => same(staff._id, memberId)) || memberId),
      })),
    };
  },
  async updateOne(filter, update) {
    const room = state.rooms.find((candidate) => roomMatches(candidate, filter));
    if (!room) return { matchedCount: 0 };
    const additions = update.$addToSet?.members?.$each || (update.$addToSet?.members ? [update.$addToSet.members] : []);
    for (const memberId of additions) {
      if (!(room.members || []).some((existing) => same(existing, memberId))) room.members.push(memberId);
    }
    if (update.$set?.historyClearedAt) room.historyClearedAt = update.$set.historyClearedAt;
    return { matchedCount: 1 };
  },
  async findById(roomId) {
    return state.rooms.find((room) => same(room._id, roomId)) || null;
  },
};
const TeamMessage = {
  find(filter = {}) {
    let rows = state.messageRows.filter((message) => same(message.roomId, filter.roomId));
    if (filter.hiddenFor?.$ne) rows = rows.filter((message) => !(message.hiddenFor || []).some((staffId) => same(staffId, filter.hiddenFor.$ne)));
    if (filter.updatedAt?.$gt) rows = rows.filter((message) => new Date(message.updatedAt) > new Date(filter.updatedAt.$gt));
    let sort = null;
    let limit = 100;
    return {
      select() { return this; },
      populate() { return this; },
      sort(value) { sort = value; return this; },
      skip() { return this; },
      limit(value) { limit = value; return this; },
      lean: async () => {
        const copy = rows.slice();
        if (sort?.updatedAt) copy.sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt));
        else if (sort?.pinned) copy.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || new Date(b.createdAt) - new Date(a.createdAt));
        return copy.slice(0, limit);
      },
    };
  },
  async create(doc) {
    const now = new Date();
    const message = {
      _id: new mongoose.Types.ObjectId(), ...doc, createdAt: now, updatedAt: now,
      attachments: (doc.attachments || []).map((file) => ({ _id: new mongoose.Types.ObjectId(), ...file })),
      poll: doc.poll ? { ...doc.poll, options: doc.poll.options.map((option) => ({ _id: new mongoose.Types.ObjectId(), ...option })) } : null,
      reactions: doc.reactions || [],
      receipts: [], hiddenFor: [], deletedForEveryone: false,
      async save() { this.updatedAt = new Date(); return this; },
    };
    state.messageRows.push(message);
    return message;
  },
  async aggregate(pipeline = []) {
    const match = pipeline.find((stage) => stage.$match)?.$match || {};
    const roomFilter = match.roomId;
    const roomIds = roomFilter?.$in || (roomFilter ? [roomFilter] : null);
    const rows = state.messageRows.filter((message) => !roomIds || roomIds.some((roomId) => same(message.roomId, roomId)));
    const grouped = new Map();
    for (const message of rows) {
      const key = String(message.roomId);
      const current = grouped.get(key) || { _id: message.roomId, attachmentCount: 0, attachmentBytes: 0 };
      for (const file of message.attachments || []) {
        current.attachmentCount += 1;
        current.attachmentBytes += Number(file.size || 0);
      }
      grouped.set(key, current);
    }
    return [...grouped.values()].filter((value) => value.attachmentCount > 0);
  },
  async deleteMany(filter = {}) {
    const before = state.messageRows.length;
    state.messageRows = state.messageRows.filter((message) => !same(message.roomId, filter.roomId));
    return { deletedCount: before - state.messageRows.length };
  },
  async findById(messageId) {
    return state.messageRows.find((message) => same(message._id, messageId)) || null;
  },
  async updateOne(filter, update) {
    const message = state.messageRows.find((row) => same(row._id, filter._id));
    if (!message) return { matchedCount: 0 };
    if (update.$addToSet?.hiddenFor && !(message.hiddenFor || []).some((value) => same(value, update.$addToSet.hiddenFor))) {
      message.hiddenFor = [...(message.hiddenFor || []), update.$addToSet.hiddenFor];
    }
    if (update.$push?.receipts) message.receipts.push(update.$push.receipts);
    message.updatedAt = new Date();
    return { matchedCount: 1 };
  },
  async bulkWrite(operations) {
    for (const operation of operations) {
      const { filter, update, arrayFilters } = operation.updateOne;
      const message = state.messageRows.find((row) => same(row._id, filter._id));
      if (!message) continue;
      const missingStaff = filter['receipts.staffId']?.$ne;
      if (update.$push?.receipts && !(message.receipts || []).some((r) => same(r.staffId, missingStaff))) {
        message.receipts.push(update.$push.receipts);
      }
      if (update.$set?.['receipts.$[receipt].readAt']) {
        const staffId = arrayFilters?.[0]?.['receipt.staffId'];
        const receipt = (message.receipts || []).find((r) => same(r.staffId, staffId) && !r.readAt);
        if (receipt) receipt.readAt = update.$set['receipts.$[receipt].readAt'];
      }
      message.updatedAt = new Date();
    }
    return { ok: 1 };
  },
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
  state.messageRows = [];
});
const staffRow = (staffId, name, allowTeamRoom = true) => ({
  _id: staffId, name, storeId: 'main', status: 'Active', isDeleted: false,
  roleId: { name: 'Staff', allowTeamRoom },
  avatarUrl: `/api/media/avatar-${String(staffId)}`,
});

const context = (scope, staff = { _id: ownId, name: 'Own employee', avatarUrl: `/api/media/avatar-${String(ownId)}` }) => ({
  user: { _id: new mongoose.Types.ObjectId(), storeId: 'main' },
  staff,
  role: { isUnrestricted: false },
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
  const result = await Ops.listTeamMessages(memberContext, roomId, {});
  assert.deepEqual(result.messages, []);
  await assert.rejects(
    () => Ops.listTeamMessages(context('assigned'), roomId, {}),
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
  assert.deepEqual(state.roomFindFilter, {
    $or: [
      { isDirect: { $ne: true } },
      { isDirect: true, members: ownId },
    ],
  });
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

test('messages appear immediately in storage with a fixed recipient list and empty receipts', async () => {
  state.defaultRoom.members = [ownId, otherId];
  const result = await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Hello team' });
  assert.equal(result.message.text, 'Hello team');
  assert.deepEqual(result.message.recipientStaffIds, [String(otherId)]);
  assert.deepEqual(result.message.receipts, []);
});

test('opening a room records delivery and focused reading for each recipient', async () => {
  state.defaultRoom.members = [ownId, otherId];
  await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Read me' });
  const reader = context('assigned');
  reader.staff = { _id: otherId, name: 'Reader' };

  const delivered = await Ops.listTeamMessages(reader, state.defaultRoom._id, { limit: 100, read: false });
  assert.ok(delivered.messages[0].receipts[0].deliveredAt);
  assert.equal(delivered.messages[0].receipts[0].readAt, null);

  const read = await Ops.listTeamMessages(reader, state.defaultRoom._id, { limit: 100, read: true });
  assert.ok(read.messages[0].receipts[0].readAt);
});

test('message info returns recipient names with delivery and read timestamps', async () => {
  state.defaultRoom.members = [ownId, otherId];
  state.staffRows = [staffRow(ownId, 'Owner'), staffRow(otherId, 'Reader')];
  await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Receipt detail' });
  const reader = context('assigned');
  reader.staff = { _id: otherId, name: 'Reader' };
  await Ops.listTeamMessages(reader, state.defaultRoom._id, { limit: 100, read: true });
  const info = await Ops.getTeamMessageInfo(context('assigned'), state.messageRows[0]._id);
  await assert.rejects(
    () => Ops.getTeamMessageInfo(context('assigned', { _id: otherId, name: 'Reader' }), state.messageRows[0]._id),
    /only the message sender/i,
  );
  assert.equal(info.recipients.length, 1);
  assert.equal(info.recipients[0].name, 'Reader');
  assert.ok(info.recipients[0].deliveredAt);
  assert.ok(info.recipients[0].readAt);
  assert.equal(info.readCount, 1);
});

test('only the message author can edit or delete for everyone; delete for me is private', async () => {
  state.defaultRoom.members = [ownId, otherId];
  await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Original' });
  const messageId = state.messageRows[0]._id;
  await assert.rejects(
    () => Ops.updateTeamMessage(context('assigned', { _id: otherId, name: 'Other' }), messageId, { text: 'Not allowed' }),
    /own messages/i,
  );
  const edited = await Ops.updateTeamMessage(context('assigned'), messageId, { text: 'Edited' });
  assert.equal(edited.message.text, 'Edited');
  await Ops.deleteTeamMessage(context('assigned'), messageId, { scope: 'me' });
  const ownList = await Ops.listTeamMessages(context('assigned'), state.defaultRoom._id, { limit: 100 });
  assert.deepEqual(ownList.messages, []);
  const otherContext = context('assigned');
  otherContext.staff = { _id: otherId, name: 'Other' };
  const otherList = await Ops.listTeamMessages(otherContext, state.defaultRoom._id, { limit: 100 });
  assert.equal(otherList.messages.length, 1);
  await assert.rejects(
    () => Ops.deleteTeamMessage(otherContext, messageId, { scope: 'everyone' }),
    /sender or a Team Room administrator/i,
  );
  await Ops.deleteTeamMessage(context('assigned'), messageId, { scope: 'everyone' });
  const visibleToOther = await Ops.listTeamMessages(otherContext, state.defaultRoom._id, { limit: 100 });
  assert.equal(visibleToOther.messages[0].deletedForEveryone, true);
});

test('Team Room includes each active member profile photo in the room directory', async () => {
  state.staffRows = [staffRow(ownId, 'Owner'), staffRow(otherId, 'Other employee')];
  state.defaultRoom.members = [ownId, otherId];
  const result = await Ops.listTeamRooms(context('assigned'));
  assert.deepEqual(result.rooms[0].memberProfiles.map((member) => member.name), ['Owner', 'Other employee']);
  assert.equal(result.rooms[0].memberProfiles[0].avatarUrl, `/api/media/avatar-${String(ownId)}`);
});

test('Team Room accepts supported document and voice-note attachments and returns metadata only', async () => {
  state.defaultRoom.members = [ownId, otherId];
  const bytes = Buffer.alloc(128, 65);
  const result = await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, {
    kind: 'attachment', text: 'Product sheet',
    attachment: { filename: 'product-sheet.pdf', contentType: 'application/pdf', data: bytes.toString('base64') },
  });
  assert.equal(result.message.attachments.length, 1);
  assert.equal(result.message.attachments[0].filename, 'product-sheet.pdf');
  assert.equal(result.message.attachments[0].size, 128);
  assert.equal(result.message.authorAvatarUrl, `/api/media/avatar-${String(ownId)}`);
  assert.equal(state.messageRows[0].attachments[0].data.length, 128);
});

test('Team Room rejects unsafe, oversized or unsupported attachments', async () => {
  state.defaultRoom.members = [ownId];
  await assert.rejects(() => Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, {
    kind: 'attachment', attachment: { filename: 'run.exe', contentType: 'application/octet-stream', data: Buffer.alloc(128, 65).toString('base64') },
  }), /not supported/i);
  await assert.rejects(() => Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, {
    kind: 'attachment', attachment: { filename: 'big.pdf', contentType: 'application/pdf', data: Buffer.alloc(3 * 1024 * 1024 + 1, 65).toString('base64') },
  }), /3 MB or smaller/i);
});

test('Team Room polls accept votes only from room members and return aggregate counts', async () => {
  state.defaultRoom.members = [ownId, otherId];
  const posted = await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, {
    kind: 'poll', text: '',
    poll: { question: 'Which meeting time?', options: ['Morning', 'Evening'], allowMultiple: false },
  });
  const messageId = state.messageRows[0]._id;
  const optionId = state.messageRows[0].poll.options[0]._id;
  const vote = await Ops.voteTeamPoll(context('assigned'), messageId, { optionIds: [String(optionId)] });
  assert.equal(vote.poll.totalVotes, 1);
  assert.equal(vote.poll.options[0].votes, 1);
  assert.equal(vote.poll.options[0].votedByMe, true);
  await assert.rejects(() => Ops.voteTeamPoll(context('assigned', { _id: new mongoose.Types.ObjectId(), name: 'Intruder' }), messageId, { optionIds: [String(optionId)] }), /not a member/i);
  assert.equal(posted.message.kind, 'poll');
});

test('Team Room reactions are limited to an active group member and toggle per member', async () => {
  state.defaultRoom.members = [ownId, otherId];
  await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Good work' });
  const messageId = state.messageRows[0]._id;
  const first = await Ops.toggleTeamMessageReaction(context('assigned'), messageId, { emoji: '👍' });
  assert.equal(first.reactions.length, 1);
  const second = await Ops.toggleTeamMessageReaction(context('assigned'), messageId, { emoji: '👍' });
  assert.equal(second.reactions.length, 0);
  await assert.rejects(() => Ops.toggleTeamMessageReaction(context('assigned', { _id: new mongoose.Types.ObjectId(), name: 'Intruder' }), messageId, { emoji: '❤️' }), /not a member/i);
});


test('Team Room administrators with all-scope edit permission can delete another member message for everyone', async () => {
  state.defaultRoom.members = [ownId, otherId];
  await Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, { kind: 'message', text: 'Moderator removal' });
  const messageId = state.messageRows[0]._id;
  const moderator = context('assigned', { _id: otherId, name: 'Moderator' });
  moderator.perms.can = (module, action) => module === 'teamRoom' && action === 'edit'
    ? [{ kind: 'all', values: [] }]
    : null;
  const result = await Ops.deleteTeamMessage(moderator, messageId, { scope: 'everyone' });
  assert.equal(result.message.deletedForEveryone, true);
  assert.equal(state.messageRows[0].deletedForEveryone, true);
});


test('employees can start one-to-one private chats and reuse the same conversation', async () => {
  state.staffRows = [staffRow(ownId, 'Owner'), staffRow(otherId, 'Other employee')];
  const contacts = await Ops.listTeamContacts(context('assigned'));
  assert.deepEqual(contacts.contacts.map((contact) => contact.name), ['Other employee']);
  assert.equal(String(state.staffFilter.storeId), 'main');

  const first = await Ops.createTeamDirectRoom(context('assigned'), { staffId: String(otherId) });
  const second = await Ops.createTeamDirectRoom(context('assigned'), { staffId: String(otherId) });
  assert.equal(String(first.room.id), String(second.room.id));
  const directRoom = state.rooms.find((room) => String(room._id) === String(first.room.id));
  assert.equal(directRoom.isDirect, true);
  assert.equal(directRoom.members.length, 2);
  assert.deepEqual(directRoom.members.map(String).sort(), [String(ownId), String(otherId)].sort());

  const list = await Ops.listTeamRooms(context('assigned'));
  const direct = list.rooms.find((room) => String(room.id) === String(first.room.id));
  assert.equal(direct.name, 'Other employee');
  assert.equal(direct.isDirect, true);
  assert.equal(direct.directPartner.avatarUrl, '/api/media/avatar-' + String(otherId));
});

test('all-scope administrators cannot list or open a private chat unless they are one of its two members', async () => {
  const thirdId = new mongoose.Types.ObjectId();
  const directId = new mongoose.Types.ObjectId();
  state.staffRows = [
    staffRow(ownId, 'Admin'),
    staffRow(otherId, 'First participant'),
    staffRow(thirdId, 'Second participant'),
  ];
  state.rooms.push({
    _id: directId,
    name: 'Direct private',
    isDirect: true,
    directPairKey: [String(otherId), String(thirdId)].sort().join(':'),
    members: [otherId, thirdId],
    createdBy: new mongoose.Types.ObjectId(),
  });

  const administrator = context('all');
  const rooms = await Ops.listTeamRooms(administrator);
  assert.equal(rooms.rooms.some((room) => String(room.id) === String(directId)), false);
  await assert.rejects(
    () => Ops.listTeamMessages(administrator, directId, { limit: 100 }),
    /not a member/i,
  );

  const participant = context('assigned', { _id: otherId, name: 'First participant' });
  const participantRooms = await Ops.listTeamRooms(participant);
  assert.equal(participantRooms.rooms.some((room) => String(room.id) === String(directId)), true);
});


test('each Team Room has a total 3 MB attachment quota enforced by the backend', async () => {
  state.defaultRoom.members = [ownId, otherId];
  state.messageRows.push({
    _id: new mongoose.Types.ObjectId(),
    roomId: state.defaultRoom._id,
    attachments: [{ size: 3 * 1024 * 1024 - 10 }],
  });
  await assert.rejects(
    () => Ops.postTeamMessage(context('assigned'), state.defaultRoom._id, {
      kind: 'attachment',
      text: 'extra file',
      attachment: {
        filename: 'small.pdf',
        contentType: 'application/pdf',
        data: Buffer.alloc(128, 65).toString('base64'),
      },
    }),
    /3 MB total file-storage limit/i,
  );
  assert.equal(state.messageRows.length, 1);
});

test('owner password-confirmed chat clear physically deletes messages and attachment bytes for all members', async () => {
  state.defaultRoom.members = [ownId, otherId];
  state.messageRows.push(
    { _id: new mongoose.Types.ObjectId(), roomId: state.defaultRoom._id, text: 'Old message', attachments: [] },
    { _id: new mongoose.Types.ObjectId(), roomId: state.defaultRoom._id, text: 'Voice note', attachments: [{ size: 2048, data: Buffer.alloc(2048) }] },
  );
  const owner = context('all');
  owner.role = { isUnrestricted: true };
  const result = await Ops.clearTeamRoomMessages(owner, state.defaultRoom._id);
  assert.equal(result.cleared, true);
  assert.equal(result.deletedMessages, 2);
  assert.equal(result.deletedAttachments, 1);
  assert.equal(result.freedBytes, 2048);
  assert.ok(result.historyClearedAt);
  assert.equal(state.defaultRoom.historyClearedAt.toISOString(), result.historyClearedAt.toISOString());
  assert.deepEqual(state.messageRows, []);
  assert.equal(state.defaultRoom.members.length, 2);
});

test('all-scope Team Room managers without the Owner role cannot hard-delete chat history', async () => {
  state.defaultRoom.members = [ownId, otherId];
  state.messageRows.push({ _id: new mongoose.Types.ObjectId(), roomId: state.defaultRoom._id, text: 'Keep me', attachments: [] });
  const manager = context('all');
  manager.role = { isUnrestricted: false };
  await assert.rejects(
    () => Ops.clearTeamRoomMessages(manager, state.defaultRoom._id),
    /Only the account owner/i,
  );
  assert.equal(state.messageRows.length, 1);
});

test('Owner cannot clear a one-to-one private conversation they are not a participant in', async () => {
  const first = new mongoose.Types.ObjectId();
  const second = new mongoose.Types.ObjectId();
  const privateRoom = {
    _id: new mongoose.Types.ObjectId(),
    name: 'Private',
    isDirect: true,
    members: [first, second],
  };
  state.rooms.push(privateRoom);
  state.messageRows.push({ _id: new mongoose.Types.ObjectId(), roomId: privateRoom._id, text: 'Private message', attachments: [] });
  const owner = context('all');
  owner.role = { isUnrestricted: true };
  await assert.rejects(
    () => Ops.clearTeamRoomMessages(owner, privateRoom._id),
    /not a member/i,
  );
  assert.equal(state.messageRows.length, 1);
});
