const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { scopedAgent } = require('../services/employeeOpsAccess');

const assignedPerms = {
  can: () => [{ kind: 'assigned', values: [] }],
};

test('assigned agent scope rejects accounts without a linked employee profile', () => {
  assert.throws(
    () => scopedAgent({ perms: assignedPerms, staff: null }, null, 'agentInventory', 'view'),
    /linked to an employee profile/i,
  );
});

test('assigned agent scope always resolves to the linked employee, ignoring requested foreign ids', () => {
  const own = new mongoose.Types.ObjectId();
  const foreign = new mongoose.Types.ObjectId();
  const result = scopedAgent({ perms: assignedPerms, staff: { _id: own } }, foreign, 'agentSales', 'view');
  assert.equal(String(result), String(own));
});

test('all-record scope can intentionally select one employee or all employees', () => {
  const target = new mongoose.Types.ObjectId();
  const ctx = { perms: { can: () => [{ kind: 'all', values: [] }] }, staff: null };
  assert.equal(String(scopedAgent(ctx, target, 'agentInventory', 'view')), String(target));
  assert.equal(scopedAgent(ctx, null, 'agentInventory', 'view'), null);
});
