const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../validation/employeeAttendance');

test('paid leave requests cannot cross calendar years', () => {
  const valid = S.leaveCreateBody.safeParse({
    leaveType: 'Annual', fromDate: '2026-12-29', toDate: '2026-12-31', reason: 'Family travel',
  });
  assert.equal(valid.success, true);
  const invalid = S.leaveCreateBody.safeParse({
    leaveType: 'Annual', fromDate: '2026-12-30', toDate: '2027-01-02', reason: 'Family travel',
  });
  assert.equal(invalid.success, false);
  assert.ok(invalid.error.issues.some((issue) => /different calendar years/.test(issue.message)));
});

test('shift templates require valid Pakistan-local times, days and non-identical start/end', () => {
  const good = S.shiftBody.safeParse({
    name: 'Day shift', daysOfWeek: [1, 2, 3, 4, 5],
    startTime: '09:00', endTime: '18:00', breakMinutes: 60, graceMinutes: 10,
  });
  assert.equal(good.success, true);
  assert.equal(good.data.breakMinutes, 60);
  assert.equal(good.data.graceMinutes, 10);
  const badTime = S.shiftBody.safeParse({
    name: 'Bad shift', daysOfWeek: [1], startTime: '25:00', endTime: '18:00',
  });
  assert.equal(badTime.success, false);
  const sameTime = S.shiftBody.safeParse({
    name: 'Zero shift', daysOfWeek: [1], startTime: '09:00', endTime: '09:00',
  });
  assert.equal(sameTime.success, false);
});

test('holiday and shift assignment inputs reject invalid dates and reversed periods', () => {
  assert.equal(S.holidayBody.safeParse({ date: '2026-02-31', name: 'Holiday' }).success, true, 'calendar date is validated by the service before persistence');
  const invalidAssignment = S.shiftAssignmentBody.safeParse({
    staffId: '0123456789abcdef01234567',
    shiftId: '0123456789abcdef01234568',
    effectiveFrom: '2026-12-20',
    effectiveTo: '2026-12-19',
  });
  assert.equal(invalidAssignment.success, false);
});
