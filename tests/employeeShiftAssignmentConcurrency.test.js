const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const stub = (rel, exports) => {
  const file = require.resolve(path.join(ROOT, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};

const session = { tx: 'shift-assignment' };
const events = [];
const assignment = {
  _id: 'assignment-1',
  staffId: 'staff-1',
  shiftId: 'shift-1',
  effectiveFrom: new Date('2026-12-01T19:00:00.000Z'),
  effectiveTo: null,
  note: '',
  async save(options) {
    events.push('save-assignment');
    assert.equal(options.session, session);
    return this;
  },
};

stub('database/models/index.js', {
  EmployeeShiftAssignment: {
    findById: () => ({
      session: async (activeSession) => {
        assert.equal(activeSession, session);
        events.push('read-assignment');
        return assignment;
      },
    }),
    findOne: () => ({
      session: () => ({
        lean: async () => {
          events.push('check-overlap');
          return null;
        },
      }),
    }),
  },
  Staff: {
    updateOne: async (filter, update, options) => {
      events.push('lock-employee');
      assert.deepEqual(filter, { _id: 'staff-1' });
      assert.deepEqual(update, { $inc: { leaveApprovalVersion: 1 } });
      assert.equal(options.session, session);
      return { matchedCount: 1 };
    },
  },
});
stub('services/tx.js', { withTx: async (fn) => fn(session) });
stub('services/audit.js', { audit: async (_ctx, _entry, activeSession) => {
  events.push('audit');
  assert.equal(activeSession, session);
} });

const Attendance = require('../services/employeeAttendanceService');

test('shift assignment end-date updates acquire employee lock before checking overlaps', async () => {
  const result = await Attendance.updateShiftAssignment(
    { user: { _id: 'manager-1' }, perms: { can: () => [{ kind: 'all', values: [] }] } },
    'assignment-1',
    { effectiveTo: '2026-12-31', note: 'Year-end schedule' },
  );
  assert.ok(events.indexOf('lock-employee') > events.indexOf('read-assignment'));
  assert.ok(events.indexOf('check-overlap') > events.indexOf('lock-employee'));
  assert.ok(events.indexOf('save-assignment') > events.indexOf('check-overlap'));
  assert.equal(assignment.note, 'Year-end schedule');
  assert.equal(result.assignment.effectiveTo, '2026-12-31');
});
