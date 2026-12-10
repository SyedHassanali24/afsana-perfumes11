const roundPKR = (value) => Math.max(0, Math.round(Number(value) || 0));

function calculateCommission(sale, rule) {
  const revenue = roundPKR(sale && sale.revenue);
  const profit = roundPKR(sale && sale.profit);
  const minimum = roundPKR(rule && rule.minSaleAmount);
  if (revenue <= 0 || revenue < minimum) {
    return { basis: rule.basis, baseAmount: 0, percentageAmount: 0, fixedAmount: 0, amount: 0 };
  }
  const baseAmount = rule.basis === 'profit' ? profit : revenue;
  const ratePercent = Math.max(0, Math.min(100, Number(rule.ratePercent) || 0));
  const fixedPerSale = roundPKR(rule.fixedPerSale);
  const percentageAmount = roundPKR(baseAmount * ratePercent / 100);
  const fixedAmount = fixedPerSale;
  return {
    basis: rule.basis,
    baseAmount,
    percentageAmount,
    fixedAmount,
    amount: percentageAmount + fixedAmount,
  };
}

function periodForDate(value) {
  const date = value instanceof Date ? value : new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) throw new TypeError('A valid sale date is required.');
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  if (!year || !month) throw new TypeError('Could not determine the Pakistan commission period.');
  return year + '-' + month;
}

function periodRange(period) {
  if (!/^\\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ''))) throw new TypeError('A valid commission period is required.');
  const [year, month] = period.split('-').map(Number);
  const pkOffsetMs = 5 * 60 * 60 * 1000;
  return {
    from: new Date(Date.UTC(year, month - 1, 1) - pkOffsetMs),
    to: new Date(Date.UTC(year, month, 1) - pkOffsetMs),
  };
}

function chooseRule(staffRule, defaultRule) {
  return staffRule && staffRule.isActive ? staffRule : defaultRule && defaultRule.isActive ? defaultRule : null;
}

module.exports = { calculateCommission, periodForDate, periodRange, chooseRule, roundPKR };
