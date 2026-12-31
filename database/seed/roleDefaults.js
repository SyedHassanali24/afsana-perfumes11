// Shared, least-privilege defaults used by both local and first-time live setup.
module.exports = function defaultRoleGrants(C) {
  const all = (actions = C.ACTIONS, modules = C.MODULES) => modules.map((module) => ({
    module, actions: [...actions], scope: { kind: 'all', values: [] },
  }));
  const own = (actions, modules) => modules.map((module) => ({
    module, actions: [...actions], scope: { kind: 'assigned', values: [] },
  }));

  const sensitive = ['roles', 'permissions', 'security', 'backup', 'accessScope', 'temporaryAccess', 'settings', 'payments'];
  const ops = ['dashboard', 'products', 'inventory', 'orders', 'shipping', 'returns', 'customers', 'reviews', 'coupons', 'notifications'];

  return [
    { key: 'owner', name: 'Owner', level: C.ROLE_LEVEL.owner, isUnrestricted: true, grants: [] },
    { key: 'super_admin', name: 'Super Admin', level: C.ROLE_LEVEL.superAdmin, grants: all() },
    { key: 'admin', name: 'Admin', level: C.ROLE_LEVEL.admin, grants: all(C.ACTIONS, C.MODULES.filter((module) => !sensitive.includes(module))) },
    {
      key: 'manager', name: 'Manager', level: C.ROLE_LEVEL.manager,
      deniedFields: ['product.costPrice', 'order.profit'],
      grants: [
        ...all(['view', 'create', 'edit', 'changeStatus'], ops),
        ...all(['view', 'create', 'edit'], ['employeeAttendance']),
        ...all(['view', 'create', 'approve'], ['leaveRequests']),
        ...all(['view'], ['leaveBalances', 'workCalendar', 'shiftSchedules']),
        ...all(['view', 'create', 'edit'], ['teamRoom']),
      ],
    },
    {
      key: 'staff', name: 'Staff', level: C.ROLE_LEVEL.staff,
      deniedFields: ['product.costPrice', 'order.profit', 'customer.address'],
      grants: [
        ...all(['view'], ['dashboard', 'orders', 'products']),
        ...own(['view', 'create', 'edit'], ['agentInventory']),
        ...own(['view', 'create'], ['agentSales']),
        ...own(['view', 'create'], ['influencerRequests']),
        ...own(['view', 'create'], ['employeeAttendance', 'leaveRequests']),
        ...own(['view'], ['leaveBalances', 'shiftSchedules']),
        ...own(['view', 'create'], ['teamRoom']),
      ],
    },
  ];
};
