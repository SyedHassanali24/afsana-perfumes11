const { createHandler } = require('../../../middleware/withApi');
const { paging, pageMeta, escapeRegex } = require('../../../middleware/pagination');
const { redact } = require('../../../middleware/redact');
const { Inventory, InventoryTransaction, Product } = require('../../../database/models');
const S = require('../../../validation/schemas');
const { adjustStock, setLowStockThreshold } = require('../../../services/inventoryService');
const { E } = require('../../../middleware/errors');
const { audit } = require('../../../services/audit');
const { scopeFilter } = require('../../../middleware/permissions');
const SCOPE_MAP = { stores: 'storeId' };

const stockStatus = (i) => { const a = i.current - i.reserved; return a <= 0 ? 'out' : a <= i.lowStockThreshold ? 'low' : 'ok'; };

const routes = [
  // Headline numbers for the stock screen.
  { method: 'GET', path: '/summary', permission: ['inventory', 'view'],
    async handler({ scopes, ctx }) {
      const match = scopeFilter(scopes, ctx.user._id, SCOPE_MAP);
      const [r] = await Inventory.aggregate([
        { $match: match },
        { $project: { current: 1, available: { $subtract: ['$current', '$reserved'] }, low: '$lowStockThreshold' } },
        { $group: { _id: null, sizes: { $sum: 1 }, units: { $sum: '$current' },
          out: { $sum: { $cond: [{ $lte: ['$available', 0] }, 1, 0] } },
          low: { $sum: { $cond: [{ $and: [{ $gt: ['$available', 0] }, { $lte: ['$available', '$low'] }] }, 1, 0] } } } },
      ]);
      return { summary: { sizes: r ? r.sizes : 0, units: r ? r.units : 0, outOfStock: r ? r.out : 0, lowStock: r ? r.low : 0 } };
    } },
  { method: 'GET', path: '/', permission: ['inventory', 'view'], query: S.inventoryQuery,
    async handler({ query, ctx, scopes }) {
      const { page, limit, skip } = paging(query);
      const filter = { ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) };
      if (query.productId) filter.productId = query.productId;
      if (query.q) { const r = new RegExp(escapeRegex(query.q), 'i'); const ps = await Product.find({ isDeleted: false, $or: [{ name: r }, { sku: r }] }).select('_id').limit(200); filter.productId = { $in: ps.map((p) => p._id) }; }
      if (query.low) filter.$expr = { $lte: [{ $subtract: ['$current', '$reserved'] }, '$lowStockThreshold'] };
      const [rows, total] = await Promise.all([
        Inventory.find(filter).populate('variantId', 'sku label sizeMl').populate('productId', 'name slug').sort({ updatedAt: -1 }).skip(skip).limit(limit).lean(),
        Inventory.countDocuments(filter),
      ]);
      const items = rows.map((i) => ({ id: i._id, variantId: i.variantId && i.variantId._id, productId: i.productId && i.productId._id, productName: i.productId && i.productId.name, sku: i.variantId && i.variantId.sku, label: i.variantId && i.variantId.label,
        current: i.current, reserved: i.reserved, available: i.current - i.reserved, damaged: i.damaged, incoming: i.incoming, lowStockThreshold: i.lowStockThreshold, status: stockStatus(i), updatedAt: i.updatedAt }));
      return { items: redact(items, ctx.perms.deniedFields), pagination: pageMeta(total, page, limit) };
    } },
  { method: 'GET', path: '/history', permission: ['inventory', 'view'], query: S.historyQuery,
    async handler({ query, ctx, scopes }) {
      const { page, limit, skip } = paging(query);
      const filter = {}; if (query.variantId) filter.variantId = query.variantId; if (query.type) filter.type = query.type;
      const storeScope = scopeFilter(scopes, ctx.user._id, SCOPE_MAP);
      if (Object.keys(storeScope).length) {
        const allowed = await Inventory.find(storeScope).select('variantId').lean();
        const allowedIds = allowed.map((i) => i.variantId);
        filter.variantId = filter.variantId ? { $in: allowedIds.filter((id) => String(id) === String(filter.variantId)) } : { $in: allowedIds };
      }
      const [rows, total] = await Promise.all([
        InventoryTransaction.find(filter).populate('variantId', 'sku label').populate('productId', 'name').populate('by', 'email').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        InventoryTransaction.countDocuments(filter),
      ]);
      return { history: rows.map((t) => ({ id: t._id, type: t.type, delta: t.delta, before: t.before, after: t.after, reason: t.reason, productName: t.productId && t.productId.name, sku: t.variantId && t.variantId.sku, by: t.by && t.by.email, at: t.createdAt })), pagination: pageMeta(total, page, limit) };
    } },
  { method: 'POST', path: '/adjust', invalidateTags: ['products'], permission: ['inventory', 'manageStock'], body: S.adjustBody, reauth: true,
    async handler({ body, ctx, scopes }) {
      const inv = await adjustStock(ctx, body, scopes);
      return { stock: { current: inv.current, reserved: inv.reserved, available: inv.current - inv.reserved, damaged: inv.damaged } };
    } },
];
routes.push({ method: 'PATCH', path: '/:variantId/threshold', invalidateTags: ['products'], permission: ['inventory', 'edit'], body: S.thresholdBody,
  async handler({ params, body, ctx, scopes, req }) {
    // Only the dedicated Admin PWA sends expectedUpdatedAt and an Idempotency-Key.
    // The existing /admin dashboard retains its original update path unchanged.
    if (body.expectedUpdatedAt) {
      return setLowStockThreshold(ctx, { variantId: params.variantId, ...body }, scopes, req.headers['idempotency-key']);
    }
    const inv = await Inventory.findOneAndUpdate({ variantId: params.variantId, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }, { $set: { lowStockThreshold: body.lowStockThreshold } }, { new: false });
    if (!inv) throw E.notFound('No inventory record for this size.');
    await audit(ctx, { action: 'inventory.threshold_changed', module: 'inventory', recordId: params.variantId, oldValue: { lowStockThreshold: inv.lowStockThreshold }, newValue: { lowStockThreshold: body.lowStockThreshold } });
    return { lowStockThreshold: body.lowStockThreshold };
  } });
exports.handler = createHandler('inventory', routes);
