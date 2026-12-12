const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const amount = (value) => Number(value || 0).toLocaleString('en-PK', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});

export function renderAgentSaleReceipt(sale) {
  if (!sale || !sale.saleNumber) throw new Error('A saved AFSANA sale is required to print a receipt.');
  const customer = sale.customer || {};
  const lines = Array.isArray(sale.lines) ? sale.lines : [];
  const total = Number(sale.revenue || 0);
  const received = Number(sale.amountReceived || 0);
  const due = Math.max(0, total - received);
  const dateText = sale.soldAt ? new Date(sale.soldAt).toLocaleString('en-PK') : '—';
  const rows = lines.map((line) => {
    const quantity = Number(line.quantity || 0);
    const unitPrice = Number(line.unitPrice || 0);
    const lineTotal = Number(line.lineTotal ?? quantity * unitPrice);
    return `<tr>
      <td><strong>${escapeHtml(line.name)}</strong><small>${escapeHtml(line.sku || '')}</small></td>
      <td class="num">${quantity}</td>
      <td class="num">Rs. ${amount(unitPrice)}</td>
      <td class="num">Rs. ${amount(lineTotal)}</td>
    </tr>`;
  }).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AFSANA Receipt ${escapeHtml(sale.saleNumber)}</title>
<style>
  *{box-sizing:border-box} body{margin:0;padding:32px;background:#f4f1f8;color:#211a2e;font:14px Arial,sans-serif}
  .sheet{max-width:760px;margin:auto;padding:42px;background:#fff;border:1px solid #e9e4ef;border-radius:18px}
  header{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;padding-bottom:26px;border-bottom:2px solid #33234d}
  .brand{font-size:29px;font-weight:800;letter-spacing:5px;color:#302044}.tag{margin-top:7px;font-size:10px;letter-spacing:3px;color:#786a8e}
  h2{margin:0 0 6px;font-size:23px}.muted{color:#786f83;font-size:12px;line-height:1.6}
  .meta{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding:24px 0}
  .meta strong{display:block;margin-bottom:5px;font-size:11px;color:#8b8196;text-transform:uppercase;letter-spacing:1px}
  table{width:100%;border-collapse:collapse;margin-top:8px} th{background:#f6f3f9;color:#6d617d;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:1px}
  th,td{padding:13px 10px;border-bottom:1px solid #eee9f2}td small{display:block;margin-top:4px;color:#8d8597;font-size:11px}
  .num{text-align:right;white-space:nowrap}.totals{width:min(100%,340px);margin:24px 0 0 auto}
  .total-row{display:flex;justify-content:space-between;gap:20px;padding:8px 0;color:#6e647a}
  .total-row strong{color:#281e38}.grand{margin-top:7px;padding-top:14px;border-top:2px solid #33234d;font-size:18px;font-weight:800}
  .paid{color:#287b55}.due{color:#a65a22}.thanks{margin-top:34px;padding-top:20px;border-top:1px solid #eee9f2;text-align:center;color:#766b85;line-height:1.7}
  .print{display:block;margin:24px auto 0;border:0;border-radius:9px;background:#302044;color:#fff;padding:12px 20px;font-weight:700;cursor:pointer}
  @media print{body{padding:0;background:#fff}.sheet{max-width:none;border:0;border-radius:0;padding:18px}.print{display:none}}
  @media(max-width:560px){body{padding:8px}.sheet{padding:20px}.meta{grid-template-columns:1fr}.brand{font-size:23px}}
</style>
</head>
<body>
<main class="sheet">
<header><div><div class="brand">AFSANA</div><div class="tag">THE ART OF SCENT</div></div><div style="text-align:right"><h2>Sales Receipt</h2><div class="muted">Receipt No. ${escapeHtml(sale.saleNumber)}<br>${escapeHtml(dateText)}</div></div></header>
<section class="meta">
  <div><strong>Customer</strong>${escapeHtml(customer.name || 'Walk-in customer')}<div class="muted">${escapeHtml(customer.phone || '')}<br>${escapeHtml(customer.email || '')}</div></div>
  <div><strong>Payment status</strong>${escapeHtml(sale.paymentStatus || 'Pending')}<div class="muted">Issued by AFSANA Employee Operations</div></div>
</section>
<table><thead><tr><th>Item</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead><tbody>${rows || '<tr><td colspan="4">No items recorded</td></tr>'}</tbody></table>
<section class="totals">
  <div class="total-row"><span>Subtotal</span><strong>Rs. ${amount(total)}</strong></div>
  <div class="total-row"><span>Amount received</span><strong class="paid">Rs. ${amount(received)}</strong></div>
  <div class="total-row grand"><span>Balance due</span><strong class="due">Rs. ${amount(due)}</strong></div>
</section>
<footer class="thanks">Thank you for choosing AFSANA.<br><strong>THE ART OF SCENT</strong></footer>
<button class="print" onclick="window.print()">Print / Save as PDF</button>
</main>
</body>
</html>`;
}

export function openAgentSaleReceipt(sale) {
  const popup = window.open('', '_blank', 'width=860,height=960');
  if (!popup) return false;
  popup.document.open();
  popup.document.write(renderAgentSaleReceipt(sale));
  popup.document.close();
  popup.focus();
  popup.print();
  return true;
}
