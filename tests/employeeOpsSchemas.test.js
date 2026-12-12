
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../validation/employeeOps');

test('agent sale accepts several distinct stock lines in one transaction', () => {
  const body = {
    customer: { name: 'Test Customer', phone: '03001234567' },
    lines: [
      { itemKey: 'item-a', quantity: 2, unitPrice: 2500 },
      { itemKey: 'item-b', quantity: 1, unitPrice: 1800 },
    ],
  };
  assert.equal(S.saleBody.safeParse(body).success, true);
});

test('stock transfer accepts multiple lines but limits a request to 30 items', () => {
  const line = { itemKey: 'item-a', quantity: 1 };
  assert.equal(S.transferBody.safeParse({ toStaffId: 'a'.repeat(24), lines: [line, { ...line, itemKey: 'item-b' }] }).success, true);
  assert.equal(S.transferBody.safeParse({ toStaffId: 'a'.repeat(24), lines: Array.from({ length: 31 }, (_, i) => ({ ...line, itemKey: 'item-' + i })) }).success, false);
});

test('franchise supply accepts several items for one retailer ledger entry', () => {
  assert.equal(S.franchiseSupplyBody.safeParse({
    franchiseId: 'b'.repeat(24),
    lines: [{ itemKey: 'item-a', quantity: 3, unitPrice: 900 }, { itemKey: 'item-b', quantity: 1, unitPrice: 2500 }],
    paidAmount: 1000,
  }).success, true);
});

test('stock reconciliation requires an exact count, reason and reauthentication password', () => {
  const base = { staffId: 'c'.repeat(24), itemKey: 'item-a', countedQuantity: 0, note: 'Physical stock count', confirmPassword: 'CurrentPassword123' };
  assert.equal(S.stockReconcileBody.safeParse(base).success, true);
  assert.equal(S.stockReconcileBody.safeParse({ ...base, countedQuantity: 1.5 }).success, false);
  assert.equal(S.stockReconcileBody.safeParse({ ...base, confirmPassword: '' }).success, false);
  assert.equal(S.stockReconcileBody.safeParse({ ...base, note: 'ok' }).success, false);
});
