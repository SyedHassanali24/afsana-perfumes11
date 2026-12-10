const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('permission matrix uses only imported Lucide icons in its module cards', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/staff/PermissionMatrix.jsx'), 'utf8');
  const imported = source.match(/import\\s*\\{([\\s\\S]*?)\\}\\s*from\\s*["']lucide-react["']/);
  assert.ok(imported, 'Lucide icon import exists');
  const names = new Set(imported[1].split(',').map((name) => name.trim()).filter(Boolean));
  const block = source.match(/const MODULE_META = \\{([\\s\\S]*?)\\n\\};/);
  assert.ok(block, 'module metadata exists');
  const icons = [...block[1].matchAll(/^\\s*[A-Za-z0-9_]+:\\s*\\[([A-Z][A-Za-z0-9_]*),/gm)].map((match) => match[1]);
  assert.ok(icons.length > 0, 'module cards declare icons');
  for (const icon of icons) assert.ok(names.has(icon), icon + ' must be imported');
});

test('HR, payroll and monthly operations cards expose only supported actions', () => {
  const source = fs.readFileSync(path.join(__dirname, '../admin/staff/PermissionMatrix.jsx'), 'utf8');
  const block = source.match(/const ACTIONS_BY_MODULE = \\{([\\s\\S]*?)\\n\\};/);
  assert.ok(block, 'module action metadata exists');
  const actions = Object.fromEntries(
    [...block[1].matchAll(/^\\s*([A-Za-z0-9_]+):\\s*\\[([^\\]]*)\\],/gm)]
      .map((match) => [match[1], match[2].split(',').map((value) => value.trim().replace(/^["']|["']$/g, '')).filter(Boolean)])
  );
  assert.deepEqual(actions.employeeAttendance, ['view', 'create', 'edit']);
  assert.deepEqual(actions.leaveRequests, ['view', 'create', 'approve']);
  assert.deepEqual(actions.leaveBalances, ['view', 'edit']);
  assert.deepEqual(actions.workCalendar, ['view', 'create', 'edit']);
  assert.deepEqual(actions.shiftSchedules, ['view', 'create', 'edit']);
  assert.deepEqual(actions.employeePayroll, ['view', 'create', 'edit', 'approve']);
  assert.deepEqual(actions.agentCommissions, ['view', 'create', 'edit', 'approve']);
  assert.deepEqual(actions.businessPeriods, ['view', 'approve']);
});
