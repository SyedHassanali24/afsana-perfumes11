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

test('retired stock transfer controls are not shipped in Employee Operations dashboard', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/agent-operations/AgentOperationsPage.jsx'), 'utf8');
  assert.doesNotMatch(source, /Stock transfers/);
  assert.doesNotMatch(source, /transferDecision/);
  assert.doesNotMatch(source, /employeeOpsApi\.transfers/);
  assert.doesNotMatch(source, /receiveTransfer/);
});
