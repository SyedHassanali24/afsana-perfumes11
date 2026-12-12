const test = require('node:test');
const assert = require('node:assert/strict');

test('customer receipt includes sale lines, amount received and balance due', async () => {
  const { renderAgentSaleReceipt } = await import('../admin/agent-operations/agentReceipt.js');
  const html = renderAgentSaleReceipt({
    saleNumber: 'ASL-000001',
    soldAt: '2026-12-11T09:00:00.000Z',
    customer: { name: 'Afsana Customer', phone: '03001234567', email: 'customer@example.com' },
    lines: [{ name: 'Rose Oud', sku: 'AFS-RO-50', quantity: 2, unitPrice: 2500, lineTotal: 5000 }],
    revenue: 5000, amountReceived: 3000, paymentStatus: 'Partially Paid',
    cost: 2800, profit: 2200,
  });
  assert.match(html, /ASL-000001/);
  assert.match(html, /Rose Oud/);
  assert.match(html, /Rs\. 5,000\.00/);
  assert.match(html, /Rs\. 3,000\.00/);
  assert.match(html, /Rs\. 2,000\.00/);
  assert.doesNotMatch(html, /2,800|2,200/);
});

test('customer receipt escapes user-provided text and does not inject markup', async () => {
  const { renderAgentSaleReceipt } = await import('../admin/agent-operations/agentReceipt.js');
  const html = renderAgentSaleReceipt({
    saleNumber: 'ASL-000002',
    customer: { name: '<script>alert(1)</script>', phone: '<img src=x onerror=alert(1)>' },
    lines: [{ name: '<svg onload=alert(1)>', quantity: 1, unitPrice: 10, lineTotal: 10 }],
    revenue: 10, amountReceived: 10,
  });
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x onerror=/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;svg/);
});

test('receipt helper rejects unsaved sale records', async () => {
  const { renderAgentSaleReceipt } = await import('../admin/agent-operations/agentReceipt.js');
  assert.throws(() => renderAgentSaleReceipt({ lines: [] }), /saved AFSANA sale/);
});
