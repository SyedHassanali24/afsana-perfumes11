const { periodRange, periodForDate } = require('./agentCommissionRules');

const PERIOD_PATTERN = /^\\d{4}-(0[1-9]|1[0-2])$/;

function effectiveSalaryRange(period) {
  if (!PERIOD_PATTERN.test(String(period || ''))) {
    throw new TypeError('Select a valid salary effective month in YYYY-MM format.');
  }
  return periodRange(period);
}

function payrollRunRange(period, now = new Date()) {
  const normalized = String(period || '');
  const range = effectiveSalaryRange(normalized);
  if (normalized > periodForDate(now)) {
    throw new RangeError('Payroll cannot be generated for a future month.');
  }
  return range;
}

module.exports = { effectiveSalaryRange, payrollRunRange };
