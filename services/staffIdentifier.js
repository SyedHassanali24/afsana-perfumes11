function staffIdentifierFilter(identifier) {
  const normalized = String(identifier || '').trim().toLowerCase();
  return { $or: [{ email: normalized }, { username: normalized }] };
}

module.exports = { staffIdentifierFilter };
