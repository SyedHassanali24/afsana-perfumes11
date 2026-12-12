const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY_MS = 86400000;
const PKT_OFFSET_MS = 5 * 3600000;

function pktDateKey(value = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(value));
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return get('year') + '-' + get('month') + '-' + get('day');
}

function isRealDateKey(value) {
  if (!DATE_KEY.test(String(value || ''))) return false;
  const [year, month, day] = String(value).split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function pktDayStart(value) {
  const key = typeof value === 'string' ? value : pktDateKey(value);
  if (!isRealDateKey(key)) throw new Error('Enter a real date in YYYY-MM-DD format.');
  return new Date(Date.parse(key + 'T00:00:00+05:00'));
}

function periodRange(period) {
  if (!PERIOD_KEY.test(String(period || ''))) throw new Error('Choose a valid month in YYYY-MM format.');
  const [year, month] = String(period).split('-').map(Number);
  return {
    from: new Date(Date.UTC(year, month - 1, 1) - PKT_OFFSET_MS),
    to: new Date(Date.UTC(year, month, 1) - PKT_OFFSET_MS),
  };
}

function daysInMonth(period) {
  if (!PERIOD_KEY.test(String(period || ''))) throw new Error('Choose a valid month in YYYY-MM format.');
  const [year, month] = String(period).split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function inclusiveDays(fromDate, toDate) {
  const from = pktDayStart(fromDate).getTime();
  const to = pktDayStart(toDate).getTime();
  if (to < from) return 0;
  return Math.floor((to - from) / DAY_MS) + 1;
}

function overlapDays(fromDate, toDate, range) {
  const from = Math.max(pktDayStart(fromDate).getTime(), range.from.getTime());
  const lastDayOfRange = range.to.getTime() - DAY_MS;
  const to = Math.min(pktDayStart(toDate).getTime(), lastDayOfRange);
  if (to < from) return 0;
  return Math.floor((to - from) / DAY_MS) + 1;
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error('Amount must be a finite number.');
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function calculateUnpaidLeaveDeduction(monthlySalary, unpaidDays, period) {
  const salary = Number(monthlySalary);
  const days = Number(unpaidDays);
  if (!Number.isFinite(salary) || salary < 0) throw new Error('Monthly salary cannot be negative.');
  if (!Number.isFinite(days) || days < 0 || !Number.isInteger(days)) throw new Error('Unpaid leave days must be a whole number.');
  const totalDays = daysInMonth(period);
  if (days > totalDays) throw new Error('Unpaid leave days cannot exceed the number of days in the month.');
  return roundMoney((salary / totalDays) * days);
}

function isLateCheckIn(checkInAt, date, shift) {
  if (!shift || shift.isActive === false || !shift.startTime) return false;
  const dayKey = typeof date === 'string' ? date : pktDateKey(date);
  if (!isRealDateKey(dayKey)) return false;
  const [year, month, day] = dayKey.split('-').map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (!Array.isArray(shift.daysOfWeek) || !shift.daysOfWeek.includes(weekday)) return false;
  const [startHour, startMinute] = String(shift.startTime).split(':').map(Number);
  const grace = Math.max(0, Number(shift.graceMinutes) || 0);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(checkInAt));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return false;
  return hour * 60 + minute >= startHour * 60 + startMinute + grace;
}

function workedMinutes(checkInAt, checkOutAt) {
  const start = new Date(checkInAt).getTime();
  const end = new Date(checkOutAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    throw new Error('Check-out must be later than check-in.');
  }
  return Math.floor((end - start) / 60000);
}

module.exports = {
  DATE_KEY, PERIOD_KEY, DAY_MS, pktDateKey, isRealDateKey, pktDayStart,
  periodRange, daysInMonth, inclusiveDays, overlapDays, roundMoney,
  calculateUnpaidLeaveDeduction, workedMinutes, isLateCheckIn,
};
