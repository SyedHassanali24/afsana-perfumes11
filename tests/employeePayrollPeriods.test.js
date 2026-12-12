const test = require('node:test');
const assert = require('node:assert/strict');
const { effectiveSalaryRange, payrollRunRange } = require('../services/employeePayrollPeriods');

test('salary terms can be scheduled for a valid future Pakistan month', () => {
  const range = effectiveSalaryRange('2027-01');
  assert.equal(range.from.toISOString(), '2026-12-31T19:00:00.000Z');
  assert.equal(range.to.toISOString(), '2027-01-31T19:00:00.000Z');
});

test('salary effective month rejects malformed periods', () => {
  assert.throws(() => effectiveSalaryRange('2027-13'), /valid salary effective month/);
  assert.throws(() => effectiveSalaryRange('not-a-month'), /valid salary effective month/);
});

test('payroll run remains unavailable for a future month', () => {
  assert.throws(
    () => payrollRunRange('2027-01', new Date('2026-12-11T00:00:00.000Z')),
    /future month/
  );
});

test('payroll run remains available for the current month', () => {
  const range = payrollRunRange('2026-12', new Date('2026-12-11T00:00:00.000Z'));
  assert.equal(range.from.toISOString(), '2026-11-30T19:00:00.000Z');
});
