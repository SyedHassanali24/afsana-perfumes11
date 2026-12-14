const { Inventory, InventoryTransaction, ProductVariant, Notification } = require('../database/models');
const { E } = require('../middleware/errors');
const { withTx } = require('./tx');
const { audit } = require('./audit');
const { scopeFilter } = require('../middleware/permissions');
const { notifyAdmin } = require('./notificationService');
const { withIdempotency } = require('./idempotency');

const SCOPE_MAP = { stores: 'storeId' };

// Sorted order avoids deadlocks when two orders touch the same variants.
const sorted = (items) => [...items].sort((a, b) => String(a.variantId).localeCompare(String(b.variantId)));

async function reserveItems(items, session) {
  for (const it of sorted(items)) {
    const inv = await Inventory.reserve(it.variantId, it.quantity, { session });
    if (inv && it.productId && String(inv.productId) !== String(it.productId)) throw E.conflict('Inventory record is linked to the wrong product.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    if (!inv) throw E.conflict('Some items are no longer available in the requested quantity.', { variantId: String(it.variantId) }, 'OUT_OF_STOCK');
  }
}
async function releaseItems(items, session) {
  for (const it of sorted(items)) {
    const inv = await Inventory.release(it.variantId, it.quantity, { session });
    if (inv && it.productId && String(inv.productId) !== String(it.productId)) throw E.conflict('Inventory record is linked to the wrong product.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    if (!inv) throw E.conflict('Stock reservation is inconsistent for this order.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
  }
}
// Shipped: reserved units physically leave. Logs an 'order' transaction per line.
async function commitItems(items, order, ctx, session) {
  for (const it of sorted(items)) {
    const inv = await Inventory.commit(it.variantId, it.quantity, { session });
    if (!inv) throw E.conflict('Stock record is inconsistent for this order.', { variantId: String(it.variantId) });
    if (String(inv.productId) !== String(it.productId)) throw E.conflict('Inventory record is linked to the wrong product.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    await InventoryTransaction.create([{ variantId: it.variantId, productId: it.productId, type: 'order', delta: -it.quantity, before: inv.current + it.quantity, after: inv.current, ref: { kind: 'Order', id: order._id }, by: ctx.user._id }], { session });
  }
}
// Cancelling an already-shipped order puts units back on the shelf.
async function restockItems(items, order, ctx, session, type = 'order_cancel') {
  for (const it of sorted(items)) {
    const inv = await Inventory.findOneAndUpdate({ variantId: it.variantId }, { $inc: { current: it.quantity } }, { new: true, session });
    if (!inv) throw E.conflict('Inventory record is missing for this order item.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    if (String(inv.productId) !== String(it.productId)) throw E.conflict('Inventory record is linked to the wrong product.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    await InventoryTransaction.create([{ variantId: it.variantId, productId: it.productId, type, delta: it.quantity, before: inv.current - it.quantity, after: inv.current, ref: { kind: 'Order', id: order._id }, by: ctx.user._id }], { session });
  }
}

// Goods coming back from a customer (Phase 7). Resellable units go back on the shelf; damaged ones never become sellable stock,
// they are only counted in `damaged` and logged (delta 0) so the history still shows what happened.
async function receiveReturnedItems(items, order, ctx, session, condition) {
  if (condition === 'Resellable') return restockItems(items, order, ctx, session, 'return');
  for (const it of sorted(items)) {
    const inv = await Inventory.findOneAndUpdate({ variantId: it.variantId }, { $inc: { damaged: it.quantity } }, { new: true, session });
    if (!inv) throw E.conflict('Inventory record is missing for this returned item.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    if (String(inv.productId) !== String(it.productId)) throw E.conflict('Inventory record is linked to the wrong product.', { variantId: String(it.variantId) }, 'STOCK_INCONSISTENT');
    await InventoryTransaction.create([{ variantId: it.variantId, productId: it.productId, type: 'return', delta: 0, before: inv.current, after: inv.current, reason: `Returned damaged (${it.quantity}) - not restocked`, ref: { kind: 'Order', id: order._id }, by: ctx.user._id }], { session });
  }
}

async function adjustStock(ctx, { variantId, type, quantity, reason }, scopes) {
  const result = await withTx(async (session) => {
    const variant = await ProductVariant.findOne({ _id: variantId, isDeleted: false, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).session(session);
    if (!variant) throw E.notFound('Variant not found.');
    const delta = type === 'damaged' ? -quantity : quantity;
    const inc = type === 'damaged' ? { current: -quantity, damaged: quantity } : { current: quantity };
    // condition lives in the update: stock can never drop below units reserved for open orders
    const inv = await Inventory.findOneAndUpdate(
      { variantId, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP), $expr: { $gte: [{ $add: ['$current', delta] }, '$reserved'] } },
      { $inc: inc }, { new: true, session });
    if (!inv) {
      if (!(await Inventory.exists({ variantId, ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP) }).session(session))) throw E.notFound('No inventory record for this variant.');
      throw E.conflict('Cannot reduce stock below the units reserved for open orders.');
    }
    const before = inv.current - delta;
    await InventoryTransaction.create([{ variantId, productId: variant.productId, type, delta, before, after: inv.current, reason, by: ctx.user._id }], { session });
    await audit(ctx, { action: 'inventory.stock_changed', module: 'inventory', recordId: variantId, oldValue: { current: before }, newValue: { current: inv.current, type, reason } }, session);
    return inv;
  });
  if (result.current - result.reserved <= result.lowStockThreshold) {
    await notifyAdmin({ type: 'low_stock', title: 'Low stock', body: `Variant ${variantId} is at ${result.current - result.reserved} available`, link: '/admin/inventory', forPermission: 'inventory.view' });
  }
  return result;
}

async function setLowStockThreshold(ctx, { variantId, lowStockThreshold, expectedUpdatedAt }, scopes, requestKey) {
  const key = String(requestKey || '').trim();
  if (!key) throw E.badRequest('An Idempotency-Key is required for versioned threshold updates.');
  const expected = expectedUpdatedAt instanceof Date ? expectedUpdatedAt : new Date(expectedUpdatedAt);
  if (!Number.isFinite(expected.getTime())) throw E.badRequest('A valid inventory version is required.');

  return withIdempotency({
    scope: `inventory-threshold:${String(variantId)}`,
    key,
    actorId: ctx.user._id,
    storeId: ctx.user.storeId || 'main',
    payload: { variantId: String(variantId), lowStockThreshold, expectedUpdatedAt: expected.toISOString() },
  }, async (session) => {
    const filter = {
      variantId,
      updatedAt: expected,
      ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP),
    };
    // Keep the version monotonic even when a write happens in the same millisecond.
    const nextUpdatedAt = new Date(Math.max(Date.now(), expected.getTime() + 1));
    const before = await Inventory.findOneAndUpdate(
      filter,
      { $set: { lowStockThreshold, updatedAt: nextUpdatedAt } },
      { new: false, session, timestamps: false },
    );

    if (!before) {
      const exists = await Inventory.exists({
        variantId,
        ...scopeFilter(scopes, ctx.user._id, SCOPE_MAP),
      }).session(session);
      if (!exists) throw E.notFound('No inventory record for this size.');
      throw E.conflict(
        'This stock record changed after it was saved offline. Refresh the inventory and review the alert level before trying again.',
        { variantId: String(variantId) },
        'STALE_WRITE',
      );
    }

    await audit(ctx, {
      action: 'inventory.threshold_changed',
      module: 'inventory',
      recordId: variantId,
      oldValue: { lowStockThreshold: before.lowStockThreshold, updatedAt: before.updatedAt },
      newValue: { lowStockThreshold, updatedAt: nextUpdatedAt },
    }, session);

    return { lowStockThreshold, updatedAt: nextUpdatedAt };
  });
}

module.exports = { reserveItems, releaseItems, commitItems, restockItems, receiveReturnedItems, adjustStock, setLowStockThreshold };
