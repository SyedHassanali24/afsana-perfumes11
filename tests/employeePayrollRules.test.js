const test = require('node:test');
const assert = require('node:assert/strict');
const { roundMoney, calculatePayrollLine } = require('../services/employeePayrollRules');

test('fixed monthly salary, allowance and additions produce gross pay', () => {
  assert.deepEqual(calculatePayrollLine({
    monthlySalary: 45000, monthlyAllowance: 5000, additions: 2500, deductions: 0,
  }), { gross: 52500, netPay: 52500 });
});

test('deductions are subtracted from gross and currency is rounded to two decimals', () => {
  assert.deepEqual(calculatePayrollLine({
    monthlySalary: 30000.125, monthlyAllowance: 0, additions: 0, deductions: 5000.126,
  }), { gross: 30000.13, netPay: 25000 });
  assert.equal(roundMoney(1.005), 1.01);
});

test('deductions cannot exceed gross and negative amounts are rejected', () => {
  assert.throws(() => calculatePayrollLine({
    monthlySalary: 25000, monthlyAllowance: 0, additions: 0, deductions: 25001,
  }), /cannot exceed/);
  assert.throws(() => calculatePayrollLine({
    monthlySalary: -1, monthlyAllowance: 0, additions: 0, deductions: 0,
  }), /cannot be negative/);
});
