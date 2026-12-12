const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const section = (source, start, end) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from, 'expected service section ' + start);
  return source.slice(from, to);
};

test('agent sale and franchise supply idempotency replays preserve current financial visibility', () => {
  const source = read('services/employeeOpsService.js');
  const sale = section(source, 'async function createSale(', 'async function listSales(');
  const supply = section(source, 'async function createFranchiseSupply(', 'async function listFranchiseSupplies(');
  assert.match(sale, /visibility:\s*\{\s*exposeProfit,\s*exposeCosts\s*\}/);
  assert.match(supply, /visibility:\s*\{\s*exposeProfit,\s*exposeCosts\s*\}/);
  assert.ok(sale.indexOf('withIdempotency(') < sale.indexOf("nextNumber('agent-sale'"), 'sale number is not consumed for a replay');
  assert.ok(supply.indexOf('withIdempotency(') < supply.indexOf("nextNumber('franchise-supply'"), 'supply number is not consumed for a replay');
});

test('franchise payment idempotency includes the current assigned employee scope', () => {
  const source = read('services/employeeOpsService.js');
  const payment = section(source, 'async function addFranchisePayment(', 'async function ensureDefaultTeamRoom(');
  assert.ok(payment.indexOf('scopedAgent(') < payment.indexOf('withIdempotency('));
  assert.match(payment, /payload:\s*\{\s*supplyId,\s*body,\s*scopedStaffId:\s*id\(scopedStaffId\)\s*\}/);
});

test('transfer creation fingerprints the current cost visibility and consumes its number only once', () => {
  const source = read('services/employeeOpsService.js');
  const transfer = section(source, 'async function createTransfer(', 'async function decideTransfer(');
  assert.match(transfer, /payload:\s*\{\s*fromStaffId,\s*body,\s*exposeCosts\s*\}/);
  assert.ok(transfer.indexOf('withIdempotency(') < transfer.indexOf("nextNumber('agent-transfer'"));
});

test('commission and payroll payout numbers are generated only inside a new idempotent execution', () => {
  const commission = read('services/agentCommissionService.js');
  const settle = section(commission, 'async function settle(ctx', 'module.exports');
  assert.ok(settle.indexOf('withIdempotency(') < settle.indexOf("nextNumber('agent-commission-settlement'"));
  const payroll = read('services/employeePayrollService.js');
  const payment = section(payroll, 'async function recordPayment(', 'async function listPayments(');
  assert.ok(payment.indexOf('withIdempotency(') < payment.indexOf("nextNumber('employee-payroll-payment'"));
});
