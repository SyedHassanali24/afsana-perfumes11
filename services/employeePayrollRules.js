function roundMoney(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw new TypeError('Payroll amounts must be valid numbers.');
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function calculatePayrollLine(line) {
  const monthlySalary = roundMoney(line.monthlySalary || 0);
  const monthlyAllowance = roundMoney(line.monthlyAllowance || 0);
  const additions = roundMoney(line.additions || 0);
  const deductions = roundMoney(line.deductions || 0);
  if ([monthlySalary, monthlyAllowance, additions, deductions].some((value) => value < 0)) {
    throw new RangeError('Payroll amounts cannot be negative.');
  }
  const gross = roundMoney(monthlySalary + monthlyAllowance + additions);
  if (deductions > gross) throw new RangeError('Deductions cannot exceed the employee gross salary.');
  return { gross, netPay: roundMoney(gross - deductions) };
}

module.exports = { roundMoney, calculatePayrollLine };
