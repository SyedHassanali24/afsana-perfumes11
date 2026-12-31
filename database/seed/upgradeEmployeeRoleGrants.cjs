// Existing installations: preview missing defaults first, then explicitly pass --apply.
// This migration only appends a default grant when the system role has no grant for that module.
// It never changes existing module grants, staff overrides, custom roles or the Owner role.
//
// Preview:
//   node database/seed/upgradeEmployeeRoleGrants.cjs
// Apply after reviewing the preview:
//   node database/seed/upgradeEmployeeRoleGrants.cjs --apply
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const { connectDB } = require('../connection');
const C = require('../constants');
const { Role } = require('../models');
const defaultRoleGrants = require('./roleDefaults');
const { mergeMissingRoleDefaults } = require('./mergeMissingRoleDefaults');

const NEW_MODULES = [
  'agentInventory', 'agentSales', 'influencerRequests', 'stockTransfers', 'franchises', 'franchiseSupplies',
  'teamRoom', 'agentCommissions', 'businessPeriods',
  'employeeAttendance', 'leaveRequests', 'leaveBalances', 'workCalendar',
  'shiftSchedules', 'employeePayroll',
];
const TARGET_ROLES = ['super_admin', 'admin', 'manager', 'staff'];
const APPLY = process.argv.includes('--apply');

async function plan(session) {
  const defaults = new Map(defaultRoleGrants(C).map((role) => [role.key, role]));
  const changes = [];
  for (const key of TARGET_ROLES) {
    const query = Role.findOne({ key, isSystem: true, isUnrestricted: { $ne: true } });
    if (session) query.session(session);
    const role = await query;
    if (!role) {
      changes.push({ key, status: 'missing-system-role', addedModules: [] });
      continue;
    }
    const base = defaults.get(key);
    const merged = mergeMissingRoleDefaults(role.grants || [], base?.grants || [], NEW_MODULES);
    changes.push({
      key,
      roleId: String(role._id),
      status: merged.addedModules.length ? 'would-update' : 'already-current',
      addedModules: merged.addedModules,
      grants: merged.grants,
    });
  }
  return changes;
}

async function main() {
  await connectDB();
  let changes;
  if (!APPLY) {
    changes = await plan(null);
    console.log(JSON.stringify({
      mode: 'DRY RUN — no database changes made',
      roles: changes.map(({ key, status, addedModules }) => ({ key, status, addedModules })),
    }, null, 2));
    return;
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      changes = await plan(session);
      for (const change of changes) {
        if (change.status !== 'would-update') continue;
        const role = await Role.findOne({ _id: change.roleId, key: change.key, isSystem: true }).session(session);
        if (!role) throw new Error(`System role ${change.key} changed during migration; no roles were updated.`);
        role.grants = change.grants;
        await role.save({ session });
      }
    });
  } finally {
    await session.endSession();
  }
  console.log(JSON.stringify({
    mode: 'APPLIED',
    roles: changes.map(({ key, status, addedModules }) => ({ key, status, addedModules })),
  }, null, 2));
}

main()
  .catch((error) => { console.error('Employee role upgrade failed:', error.message || error); process.exitCode = 1; })
  .finally(async () => { await mongoose.disconnect().catch(() => {}); });
