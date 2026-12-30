// Every module in database/constants.MODULES appears exactly once.
module.exports = [
  ['Overview', ['dashboard', 'analytics', 'websiteAnalytics', 'salesAnalytics', 'productAnalytics', 'customerAnalytics', 'reports']],
  ['Catalog', ['products', 'categories', 'collections', 'brands', 'inventory', 'suppliers', 'purchaseOrders']],
  ['Sales', ['orders', 'shipping', 'payments', 'returns', 'refunds', 'customers', 'carts', 'wishlists', 'abandonedCarts', 'reviews']],
  ['Marketing', ['coupons', 'flashSales', 'giftBoxes', 'giftCards', 'loyalty', 'campaigns']],
  ['Growth & attribution', ['referrals', 'influencerRequests', 'commissions']],
  ['Content', ['homepage', 'navigation', 'banners', 'pages', 'faq', 'announcements', 'seo']],
  ['Finance', ['finance', 'expenses', 'profit', 'employeePayroll']],
  ['Team & HR', ['staff', 'roles', 'permissions', 'accessScope', 'temporaryAccess', 'sessions', 'auditLogs', 'security', 'teamRoom', 'employeeAttendance', 'leaveRequests', 'leaveBalances', 'workCalendar', 'shiftSchedules']],
  ['Agent operations', ['agentInventory', 'agentSales', 'stockTransfers', 'franchises', 'franchiseSupplies', 'agentCommissions', 'businessPeriods']],
  ['System', ['notifications', 'email', 'whatsapp', 'tracking', 'backup', 'settings']],
];
