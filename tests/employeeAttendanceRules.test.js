const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../services/employeeAttendanceRules');

test('Pakistan day keys and payroll month ranges use PKT midnight boundaries', () => {
  assert.equal(R.pktDateKey(new Date('2026-12-10T20:00:00.000Z')), '2026-12-11');
  assert.equal(R.pktDayStart('2026-12-11').toISOString(), '2026-12-10T19:00:00.000Z');
  const range = R.periodRange('2026-12');
  assert.equal(range.from.toISOString(), '2026-11-30T19:00:00.000Z');
  assert.equal(range.to.toISOString(), '2026-12-31T19:00:00.000Z');
  assert.equal(R.isRealDateKey('2026-02-29'), false);
  assert.equal(R.isRealDateKey('2024-02-29'), true);
  assert.throws(() => R.pktDayStart('2026-02-30'), /real date/);
});

test('leave day counting includes both dates and counts only overlap with the payroll month', () => {
  const range = R.periodRange('2026-11');
  assert.equal(R.inclusiveDays('2026-11-03', '2026-11-04'), 2);
  assert.equal(R.overlapDays('2026-10-30', '2026-11-02', range), 2);
  assert.equal(R.overlapDays('2026-11-29', '2026-12-02', range), 2);
  assert.equal(R.overlapDays('2026-10-20', '2026-10-22', range), 0);
  assert.equal(R.daysInMonth('2026-11'), 30);
  assert.equal(R.daysInMonth('2024-02'), 29);
});

test('unpaid leave deduction is prorated against fixed salary calendar days only', () => {
  assert.equal(R.calculateUnpaidLeaveDeduction(30000, 2, '2026-11'), 2000);
  assert.equal(R.calculateUnpaidLeaveDeduction(31000, 1, '2026-12'), 1000);
  assert.equal(R.calculateUnpaidLeaveDeduction(29000, 1, '2024-02'), 1000);
  assert.throws(() => R.calculateUnpaidLeaveDeduction(30000, 31, '2026-11'), /cannot exceed/);
  assert.throws(() => R.calculateUnpaidLeaveDeduction(-1, 1, '2026-11'), /cannot be negative/);
});

test('worked time is calculated in whole minutes and rejects invalid check-out times', () => {
  assert.equal(R.workedMinutes('2026-12-11T04:00:00Z', '2026-12-11T12:30:59Z'), 510);
  assert.throws(() => R.workedMinutes('2026-12-11T12:00:00Z', '2026-12-11T11:59:00Z'), /later than check-in/);
});

test('assigned shift grace period marks only scheduled-day late arrivals', () => {
  const shift = { isActive: true, daysOfWeek: [1, 2, 3, 4, 5], startTime: '09:00', endTime: '18:00', graceMinutes: 10 };
  assert.equal(R.isLateCheckIn('2026-12-11T04:09:00.000Z', '2026-12-11', shift), false, '09:09 PKT is within grace');
  assert.equal(R.isLateCheckIn('2026-12-11T04:10:00.000Z', '2026-12-11', shift), true, '09:10 PKT reaches the grace boundary');
  assert.equal(R.isLateCheckIn('2026-12-12T05:00:00.000Z', '2026-12-12', shift), false, 'Saturday is not a scheduled workday');
  assert.equal(R.isLateCheckIn('2026-12-11T04:30:00.000Z', '2026-12-11', { ...shift, isActive: false }), false);
  assert.equal(R.isLateCheckIn('2026-12-11T04:30:00.000Z', '2026-12-11', null), false);
});
