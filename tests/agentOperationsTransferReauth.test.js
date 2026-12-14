const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('receiving a stock transfer requires server-side password re-confirmation', () => {
  const routeSource = fs.readFileSync(path.join(__dirname, '../cloudflare/api/agent-operations/index.js'), 'utf8');
  const route = routeSource.split('\n').find((line) => line.includes("path: '/transfers/:id/receive'"));
  assert.ok(route, 'receiver transfer route exists');
  assert.match(route, /permission: \['stockTransfers', 'receive'\]/);
  assert.match(route, /reauth: true/);
});

test('six retired modules and their heavy dashboard fetches are removed', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/agent-operations/AgentOperationsPage.jsx'), 'utf8');
  const labels = [
    'Inventory', 'Sales & profit', 'Stock transfers',
    'Commissions & payroll', 'Monthly close', 'Fixed salary payroll',
  ];
  for (const label of labels) assert.ok(!source.includes(label), label + ' should be removed from the dashboard');
  for (const expression of [
    /employeeOpsApi\.stockMovements/,
    /employeeOpsApi\.stockRequests/,
    /employeeOpsApi\.sales/,
    /employeeOpsApi\.monthlyReport/,
    /employeeOpsApi\.transfers/,
    /employeeOpsApi\.employees/,
    /employeeOpsApi\.closedPeriods/,
  ]) assert.doesNotMatch(source, expression);

  const serviceApi = fs.readFileSync(path.join(__dirname, '../src/services/index.js'), 'utf8');
  assert.doesNotMatch(serviceApi, /employeePayrollApi/);
  assert.doesNotMatch(serviceApi, /agentCommissionsApi/);
});
