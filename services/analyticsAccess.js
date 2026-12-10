function hasPermission(perms, module, action = 'view') {
  if (!perms || typeof perms.can !== 'function') return false;
  const granted = perms.can(module, action);
  if (Array.isArray(granted)) return granted.length > 0;
  return granted === true;
}

function getAnalyticsAccess(perms) {
  return {
    website: hasPermission(perms, 'websiteAnalytics'),
    sales: hasPermission(perms, 'salesAnalytics'),
    products: hasPermission(perms, 'productAnalytics'),
    customers: hasPermission(perms, 'customerAnalytics'),
  };
}

module.exports = { hasPermission, getAnalyticsAccess };
