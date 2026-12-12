const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const amount = (value) => Number(value || 0).toLocaleString('en-PK', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const money = (value) => `PKR ${amount(value)}`;
const dateText = (value) => value
  ? new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
  : '—';

export function renderEmployeePayslip(employee, period, runStatus, payments = []) {
  if (!employee || !employee.staffId || !employee.staffName || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ''))) {
    throw new Error('A valid employee and payroll period are required to print a salary slip.');
  }
  const safePayments = Array.isArray(payments) ? payments : [];
  const paid = Number(employee.paidAmount || 0);
  const net = Number(employee.netPay || 0);
  const balance = Math.max(0, Number(employee.balance ?? net - paid));
  const isDraft = runStatus === 'Draft';
  const paymentRows = [...safePayments]
    .sort((a, b) => new Date(a.paidAt || 0) - new Date(b.paidAt || 0))
    .map((payment) => `<tr>
      <td><strong>${escapeHtml(payment.paymentNumber || '—')}</strong></td>
      <td>${escapeHtml(dateText(payment.paidAt))}</td>
      <td>${escapeHtml(payment.method || '—')}</td>
      <td>${escapeHtml(payment.reference || '—')}</td>
      <td class="num">${escapeHtml(money(payment.amount))}</td>
    </tr>`).join('');
  const statusText = isDraft ? 'DRAFT — NOT APPROVED' : String(employee.paymentStatus || runStatus || 'Pending').toUpperCase();
  const otherDeductions = Number(employee.otherDeductions ?? Math.max(0, Number(employee.deductions || 0) - Number(employee.unpaidLeaveDeduction || 0)));
  const salaryRows = [
    ['Fixed monthly salary', employee.monthlySalary],
    ['Monthly allowance', employee.monthlyAllowance],
    ['Additional earnings', employee.additions],
  ].map(([label, value]) => `<div class="line"><span>${label}</span><strong>${escapeHtml(money(value))}</strong></div>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AFSANA Salary Slip — ${escapeHtml(period)} — ${escapeHtml(employee.staffName)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:30px;background:#f4f1f8;color:#241b32;font:14px Arial,Helvetica,sans-serif}
  .sheet{max-width:780px;margin:auto;padding:42px;background:#fff;border:1px solid #e7e1ef;border-radius:18px}
  header{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:24px;border-bottom:2px solid #302044}
  .brand{font-size:30px;font-weight:800;letter-spacing:5px;color:#302044}
  .tag{margin-top:7px;font-size:10px;letter-spacing:3px;color:#81748e}
  h1{margin:0 0 7px;font-size:23px;color:#302044}
  .muted{color:#81778c;font-size:12px;line-height:1.6}
  .status{display:inline-block;margin-top:10px;padding:7px 10px;border-radius:6px;background:#f3eff8;color:#624b87;font-size:10px;font-weight:800;letter-spacing:1px}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:24px 0}
  .meta strong.label{display:block;margin-bottom:6px;font-size:10px;color:#8a8194;text-transform:uppercase;letter-spacing:1.3px}
  .meta .value{font-size:15px;font-weight:700;color:#2c2339}
  h2{margin:24px 0 10px;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#6e617d}
  .lines{border-top:1px solid #eee9f2}
  .line{display:flex;justify-content:space-between;gap:18px;padding:12px 2px;border-bottom:1px solid #eee9f2;color:#6e647a}
  .line strong{color:#2c2339;white-space:nowrap}
  .summary{width:min(100%,390px);margin:20px 0 0 auto;padding:16px 18px;background:#f8f6fa;border-radius:12px}
  .summary .line{padding:8px 0}
  .summary .net{margin-top:5px;padding-top:13px;border-top:2px solid #302044;font-size:17px}
  .summary .balance{color:#634b8e}
  table{width:100%;border-collapse:collapse;margin-top:8px}
  th{background:#f6f3f9;color:#756a82;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.8px}
  th,td{padding:12px 9px;border-bottom:1px solid #eee9f2}
  td small{display:block;margin-top:3px;color:#8d8597;font-size:11px}
  .num{text-align:right;white-space:nowrap}
  .note{margin-top:18px;padding:12px 14px;border-left:3px solid #8b78b8;background:#faf9fc;color:#70677d;font-size:12px;line-height:1.6}
  .signature{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:42px}
  .signature div{padding-top:9px;border-top:1px solid #bdb4c9;color:#81778c;font-size:11px}
  footer{margin-top:34px;padding-top:18px;border-top:1px solid #eee9f2;text-align:center;color:#81778c;font-size:11px;line-height:1.7}
  .print{display:block;margin:24px auto 0;border:0;border-radius:9px;background:#302044;color:#fff;padding:12px 20px;font-weight:700;cursor:pointer}
  @media print{body{padding:0;background:#fff}.sheet{max-width:none;border:0;border-radius:0;padding:18px}.print{display:none}.status{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  @media(max-width:560px){body{padding:8px}.sheet{padding:20px}.meta{grid-template-columns:1fr}.brand{font-size:24px}header{gap:12px}}
</style>
</head>
<body>
<main class="sheet">
<header>
  <div><div class="brand">AFSANA</div><div class="tag">THE ART OF SCENT</div></div>
  <div style="text-align:right"><h1>Employee Salary Slip</h1><div class="muted">Payroll period · ${escapeHtml(period)}</div><div class="status">${escapeHtml(statusText)}</div></div>
</header>
<section class="meta">
  <div><strong class="label">Employee</strong><div class="value">${escapeHtml(employee.staffName)}</div><div class="muted">${escapeHtml(employee.jobTitle || 'Employee')}</div></div>
  <div><strong class="label">Payroll details</strong><div class="value">${escapeHtml(dateText(new Date()))}</div><div class="muted">Salary statement · ${escapeHtml(monthLabel(period))}</div></div>
</section>
<h2>Earnings</h2>
<section class="lines">
  ${salaryRows}
  <div class="line"><span>Gross earnings</span><strong>${escapeHtml(money(employee.gross))}</strong></div>
  <div class="line"><span>Approved unpaid leave (${Number(employee.unpaidLeaveDays || 0)} days)</span><strong>− ${escapeHtml(money(employee.unpaidLeaveDeduction))}</strong></div>
  <div class="line"><span>Other deductions</span><strong>− ${escapeHtml(money(otherDeductions))}</strong></div>
  <div class="line"><span>Total deductions</span><strong>− ${escapeHtml(money(employee.deductions))}</strong></div>
</section>
<section class="summary">
  <div class="line net"><span>Net salary payable</span><strong>${escapeHtml(money(net))}</strong></div>
  <div class="line"><span>Paid to date</span><strong>${escapeHtml(money(paid))}</strong></div>
  <div class="line balance"><span>Remaining balance</span><strong>${escapeHtml(money(balance))}</strong></div>
</section>
<h2>Payment history for this month</h2>
<table>
  <thead><tr><th>Payment no.</th><th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead>
  <tbody>${paymentRows || '<tr><td colspan="5" class="muted">No payments recorded for this employee in this period.</td></tr>'}</tbody>
</table>
${employee.unpaidLeaveDays ? `<div class="note">Unpaid leave deduction is calculated as fixed monthly salary ÷ calendar days in the month × ${Number(employee.unpaidLeaveDays)} approved day(s). Allowances are not reduced.</div>` : ''}
${employee.adjustmentNote ? `<div class="note"><strong>Adjustment note:</strong> ${escapeHtml(employee.adjustmentNote)}</div>` : ''}
<div class="signature"><div>Employee acknowledgement</div><div>Authorised signature</div></div>
<footer>Computer-generated salary statement from AFSANA Employee Operations.<br><strong>AFSANA · THE ART OF SCENT</strong></footer>
<button class="print" onclick="window.print()">Print / Save as PDF</button>
</main>
</body>
</html>`;
}

function monthLabel(period) {
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat('en-PK', { timeZone: 'Asia/Karachi', month: 'long', year: 'numeric' })
    .format(new Date(Date.UTC(year, month - 1, 15)));
}

export function openEmployeePayslip(employee, period, runStatus, payments = []) {
  const popup = window.open('', '_blank', 'width=900,height=1000');
  if (!popup) return false;
  popup.document.open();
  popup.document.write(renderEmployeePayslip(employee, period, runStatus, payments));
  popup.document.close();
  popup.focus();
  popup.print();
  return true;
}
