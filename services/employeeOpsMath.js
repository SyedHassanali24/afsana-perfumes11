function weightedAverageCost(oldQty, oldCost, newQty, newCost) {
  const previousQuantity = Math.max(0, Number(oldQty) || 0);
  const incomingQuantity = Math.max(0, Number(newQty) || 0);
  const totalQuantity = previousQuantity + incomingQuantity;
  if (!totalQuantity) return 0;
  const previousValue = previousQuantity * Math.max(0, Number(oldCost) || 0);
  const incomingValue = incomingQuantity * Math.max(0, Number(newCost) || 0);
  return Math.round(((previousValue + incomingValue) / totalQuantity) * 100) / 100;
}

module.exports = { weightedAverageCost };
