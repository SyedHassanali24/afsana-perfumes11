const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('franchise outstanding payment route requires password re-confirmation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../cloudflare/api/agent-operations/index.js'), 'utf8');
  const route = source.split('\n').find((line) => line.includes("path: '/franchise-supplies/:id/payments'"));
  assert.ok(route, 'franchise payment route exists');
  assert.match(route, /permission: \['franchiseSupplies', 'edit'\]/);
  assert.match(route, /reauth: true/);
});

test('Team Room directory passes the signed-in request context for scope enforcement', () => {
  const source = fs.readFileSync(path.join(__dirname, '../cloudflare/api/agent-operations/index.js'), 'utf8');
  const route = source.split('\n').find((line) => line.includes("path: '/team/directory'"));
  assert.ok(route, 'Team Room directory route exists');
  assert.match(route, /permission: \['teamRoom', 'create'\]/);
  assert.match(route, /handler: \(\{ ctx \}\) => T\.listTeamDirectory\(ctx\)/);
});
