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

test('stock, payment, commission and payroll write routes forward idempotency keys', () => {
  const sources = [
    ['agent-operations/index.js', ['T.createSale(ctx, body, req.headers', 'T.createTransfer(ctx, body, req.headers', 'T.createFranchiseSupply(ctx, body, req.headers', 'T.addFranchisePayment(ctx, params.id, body, req.headers']],
    ['agent-commissions/index.js', ['C.settle(ctx, body, req.headers']],
    ['employee-payroll/index.js', ['P.recordPayment(ctx, params.period, body, req.headers']],
  ];
  for (const [file, patterns] of sources) {
    const source = fs.readFileSync(path.join(__dirname, '../cloudflare/api', file), 'utf8');
    for (const pattern of patterns) assert.ok(source.includes(pattern), file + ' must forward ' + pattern);
  }
});


test('permanent Team Room history deletion requires the Owner password confirmation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../cloudflare/api/agent-operations/index.js'), 'utf8');
  const route = source.split('\n').find((line) => line.includes("path: '/team/rooms/:id/clear'"));
  assert.ok(route, 'Team Room clear route exists');
  assert.match(route, /permission: \['teamRoom', 'delete'\]/);
  assert.match(route, /reauth: true/);
});

test('central project cache purge requires backup owner access and password re-confirmation', () => {
  const source = fs.readFileSync(path.join(__dirname, '../cloudflare/api/storage/index.js'), 'utf8');
  const start = source.indexOf("path: '/admin/cache/clear'");
  assert.notEqual(start, -1, 'central cache clear route exists');
  const end = source.indexOf('handler:', start);
  const route = source.slice(start, end > -1 ? end : undefined);
  assert.match(route, /permission: \['backup', 'export'\]/);
  assert.match(route, /reauth: true/);
});
