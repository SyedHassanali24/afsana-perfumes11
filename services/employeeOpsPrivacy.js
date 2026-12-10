function granted(perms, module, action) {
  const scopes = perms?.can?.(module, action);
  return Array.isArray(scopes) ? scopes.length > 0 : scopes === true;
}

function denied(perms, field) {
  const fields = perms?.deniedFields;
  return fields instanceof Set ? fields.has(field) : Array.isArray(fields) ? fields.includes(field) : false;
}

function canViewProfit(perms) {
  return granted(perms, 'profit', 'view') && !denied(perms, 'order.profit');
}

function canViewCosts(perms) {
  return canViewProfit(perms) && !denied(perms, 'product.costPrice');
}

function visibleStockLines(lines, perms) {
  const profitAllowed = canViewProfit(perms);
  const costsAllowed = canViewCosts(perms);
  return (lines || []).map((line) => {
    const { unitCost, lineCost, lineProfit, ...safe } = line;
    return {
      ...safe,
      ...(costsAllowed ? { unitCost, lineCost } : {}),
      ...(profitAllowed ? { lineProfit } : {}),
    };
  });
}

module.exports = { granted, denied, canViewProfit, canViewCosts, visibleStockLines };
