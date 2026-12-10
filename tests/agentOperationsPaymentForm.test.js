const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('franchise payment form sends the password required by its API re-auth guard', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/agent-operations/AgentOperationsPage.jsx'), 'utf8');
  assert.match(source, /const \[paymentPassword, setPaymentPassword\] = useState\(" "\)|const \[paymentPassword, setPaymentPassword\] = useState\(" "\)/);
  assert.match(source, /reference: payment\.reference, confirmPassword: paymentPassword/);
  assert.match(source, /Confirm with your password/);
  assert.match(source, /type="password" autoComplete="current-password"[^>]*value=\{paymentPassword\}/);
});
