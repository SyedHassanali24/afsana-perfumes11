const mongoose = require('mongoose');
const {
  User, Staff, Role, Product, ProductVariant, AgentStock, AgentStockRequest, AgentStockMovement,
  AgentSale, Customer, CustomerEmail, AgentStockTransfer, Franchise, FranchiseStock, FranchiseSupply, TeamRoom, TeamMessage,
  nextNumber,
} = require('../database/models');
const { E } = require('../middleware/errors');
const { paging, pageMeta, escapeRegex } = require('../middleware/pagination');
const { withTx } = require('./tx');
const { withIdempotency } = require('./idempotency');
const { audit } = require('./audit');
const { notifyAdmin } = require('./notificationService');
const { normalizePhone } = require('./phone');
const { granted, canViewProfit, canViewCosts, visibleStockLines, visibleAgentPerformance } = require('./employeeOpsPrivacy');

const id = (v) => String(v || '');
const objectId = (v) => new mongoose.Types.ObjectId(String(v));
const asNumber = (v) => Math.max(0, Number(v) || 0);
const pct = (profit, revenue) => revenue > 0 ? Math.round((profit / revenue) * 10000) / 100 : 0;
const { weightedAverageCost } = require('./employeeOpsMath');
const { createForSaleCommission, resolveProductProfit } = require('./agentCommissionService');
const { assertPeriodOpen } = require('./agentOperationsPeriodService');
const { periodForDate } = require('./agentCommissionRules');
const currentAgent = (ctx) => ctx.staff && ctx.staff._id;
const hasAll = (ctx, module, action) => (ctx.perms.can(module, action) || []).some((s) => s.kind === 'all');
const { scopedAgent } = require('./employeeOpsAccess');
const dateFilter = (from, to, field) => {
  const out = {};
  if (from || to) out[field] = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
  return out;
};

function mergeLines(lines) {
  const map = new Map();
  for (const line of lines) {
    const key = String(line.itemKey);
    const prev = map.get(key);
    map.set(key, { ...line, quantity: (prev?.quantity || 0) + Number(line.quantity || 0) });
  }
  return [...map.values()].sort((a, b) => a.itemKey.localeCompare(b.itemKey));
}

async function productSnapshot(variantId, session) {
  const variantQuery = ProductVariant.findOne({ _id: variantId, isDeleted: false });
  if (session) variantQuery.session(session);
  const variant = await variantQuery.lean();
  if (!variant) throw E.badRequest('Selected product size is not available.');
  const productQuery = Product.findOne({ _id: variant.productId, isDeleted: false });
  if (session) productQuery.session(session);
  const product = await productQuery.lean();
  if (!product || product.status !== 'Active') throw E.badRequest('Selected product is not active.');
  return {
    itemKey: id(variant._id), kind: 'product', variantId: variant._id, productId: product._id,
    name: product.name, sku: variant.sku, image: product.media?.[0]?.url || '',
    quantity: 0, unitCost: 0,
  };
}

async function prepareRequestLines(lines, session) {
  const out = [];
  for (const line of mergeLines(lines)) {
    if (line.kind === 'product') {
      const snapshot = await productSnapshot(line.variantId, session);
      out.push({ ...snapshot, quantity: line.quantity });
    } else {
      const kind = line.kind;
      const name = String(line.name || (kind === 'bag' ? 'AFSANA Bag' : kind === 'box' ? 'AFSANA Box' : kind === 'testerbox' ? 'Tester Box' : 'Accessory')).trim();
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70) || kind;
      out.push({ itemKey: `pack:${kind}:${slug}`, kind, name, quantity: line.quantity, unitCost: 0 });
    }
  }
  return out;
}

function stockShape(s, exposeCost) {
  return {
    id: s._id, staffId: s.staffId?._id || s.staffId, staffName: s.staffId?.name || '', itemKey: s.itemKey, kind: s.kind, variantId: s.variantId, productId: s.productId,
    name: s.name, sku: s.sku || '', image: s.image || '', quantity: s.quantity || 0,
    reserved: s.reserved || 0, available: Math.max(0, (s.quantity || 0) - (s.reserved || 0)),
    ...(exposeCost ? { unitCost: s.unitCost || 0 } : {}), lowStockThreshold: s.lowStockThreshold || 0, updatedAt: s.updatedAt,
  };
}

async function listProductCatalog() {
  const variants = await ProductVariant.find({ isDeleted: false }).select('productId sku barcode label sizeMl price salePrice isActive').populate('productId', 'name status media').sort({ createdAt: -1 }).limit(1000).lean();
  const products = variants.filter((v) => v.productId && v.productId.status === 'Active' && v.isActive !== false)
    .map((v) => ({
      itemKey: id(v._id), kind: 'product', variantId: v._id, productId: v.productId._id,
      name: v.productId.name, sku: v.sku, barcode: v.barcode || '', size: v.label || (v.sizeMl ? `${v.sizeMl}ml` : ''),
      price: v.salePrice || v.price || 0, image: v.productId.media?.[0]?.url || '',
    }));
  return { products, packaging: [{ itemKey: 'pack:bag:afsana-bag', kind: 'bag', name: 'AFSANA Bag' }, { itemKey: 'pack:box:afsana-box', kind: 'box', name: 'AFSANA Box' }, { itemKey: 'pack:testerbox:tester-box', kind: 'testerbox', name: 'Tester Box' }] };
}

async function listStock(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'agentInventory', 'view');
  const filter = staffId ? { staffId } : {};
  const rows = await AgentStock.find(filter).populate('staffId', 'name').sort({ kind: 1, name: 1 }).limit(1000).lean();
  const summary = rows.reduce((out, s) => {
    out.units += s.quantity || 0;
    out.available += Math.max(0, (s.quantity || 0) - (s.reserved || 0));
    if (s.kind === 'product') out.perfumes += s.quantity || 0;
    else if (s.kind === 'bag') out.bags += s.quantity || 0;
    else if (s.kind === 'box') out.boxes += s.quantity || 0;
    return out;
  }, { units: 0, available: 0, perfumes: 0, bags: 0, boxes: 0 });
  const canSeeCosts = canViewCosts(ctx.perms);
  return { stock: rows.map((row) => stockShape(row, canSeeCosts)), summary, staffId: staffId || null, canReconcileAll: hasAll(ctx, 'agentInventory', 'manageStock'), canSeeCosts, canSeeProfit: canViewProfit(ctx.perms) };
}



async function listStockMovements(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'agentInventory', 'view');
  const filter = { ...dateFilter(query.from, query.to, 'createdAt') };
  if (staffId) filter.staffId = staffId;
  if (query.itemKey) filter.itemKey = query.itemKey;
  if (query.status) filter.type = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    AgentStockMovement.find(filter).populate('staffId', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AgentStockMovement.countDocuments(filter),
  ]);
  return {
    movements: rows.map((m) => ({
      id: m._id, staffId: m.staffId?._id || m.staffId, staffName: m.staffId?.name || '',
      itemKey: m.itemKey, itemName: m.name, kind: m.kind, delta: m.delta,
      before: m.before, after: m.after, ...(canViewCosts(ctx.perms) ? { unitCost: m.unitCost } : {}), type: m.type,
      refKind: m.refKind, refId: m.refId, note: m.note || '', createdAt: m.createdAt,
    })),
    pagination: pageMeta(total, page, limit),
  };
}

async function reconcileStock(ctx, body) {
  const canReconcileAll = hasAll(ctx, 'agentInventory', 'manageStock');
  if (!canReconcileAll && body.staffId && id(body.staffId) !== id(currentAgent(ctx))) {
    throw E.forbidden('You can reconcile only your own assigned stock.');
  }
  const staffId = canReconcileAll ? (body.staffId ? objectId(body.staffId) : null) : currentAgent(ctx);
  if (!staffId) throw E.badRequest('Select an employee whose stock is being reconciled.');
  return withTx(async (session) => {
    const stock = await AgentStock.findOne({ staffId, itemKey: body.itemKey }).session(session);
    if (!stock) throw E.notFound('The selected employee does not have this stock item.');
    if (body.countedQuantity < (stock.reserved || 0)) {
      throw E.conflict('The counted quantity cannot be lower than units reserved for pending transfers.');
    }
    const before = stock.quantity || 0;
    const delta = body.countedQuantity - before;
    if (delta === 0) return { adjustment: { staffId, itemKey: stock.itemKey, before, after: before, delta: 0, unchanged: true } };
    const updated = await AgentStock.findOneAndUpdate(
      { _id: stock._id, quantity: before, reserved: { $lte: body.countedQuantity } },
      { $set: { quantity: body.countedQuantity, lastMovementAt: new Date() } },
      { new: true, session },
    );
    if (!updated) throw E.conflict('Stock changed while reconciling. Refresh and try again.');
    await AgentStockMovement.create([{
      staffId, itemKey: stock.itemKey, kind: stock.kind, name: stock.name, variantId: stock.variantId,
      delta, before, after: updated.quantity, unitCost: stock.unitCost, type: 'adjustment',
      refKind: 'Manual', note: body.note, by: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'agent_stock.reconciled', module: 'agentInventory', recordId: stock._id,
      oldValue: { quantity: before }, newValue: { staffId, itemKey: stock.itemKey, quantity: updated.quantity, delta, note: body.note },
    }, session);
    return { adjustment: { staffId, itemKey: stock.itemKey, before, after: updated.quantity, delta, note: body.note } };
  });
}

async function requestStock(ctx, body) {
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden();
  const lines = await prepareRequestLines(body.lines);
  const request = await AgentStockRequest.create({
    staffId, lines, requestNote: body.requestNote || '', createdBy: ctx.user._id,
  });
  await notifyAdmin({
    type: 'inventory_change', title: 'Staff stock request awaiting approval',
    body: (ctx.staff?.name || ctx.user.name || 'A staff member') + ' requested ' + lines.length + ' stock item(s).',
    link: '/admin/agent-stock-requests', forPermission: 'agentInventory.approve',
    idempotencyKey: 'agent-stock-request-' + String(request._id),
  });
  return { request: { id: request._id, status: request.status, lines: request.lines, createdAt: request.createdAt } };
}

async function listStockRequests(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'agentInventory', 'view');
  const filter = {};
  if (staffId) filter.staffId = staffId;
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    AgentStockRequest.find(filter).populate('staffId', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AgentStockRequest.countDocuments(filter),
  ]);
  return { requests: rows.map((r) => ({
    id: r._id, staffId: r.staffId?._id, staffName: r.staffId?.name || 'Employee',
    lines: r.lines, status: r.status, requestNote: r.requestNote, reviewNote: r.reviewNote,
    createdAt: r.createdAt, reviewedAt: r.reviewedAt,
  })), pagination: pageMeta(total, page, limit) };
}

async function reviewStockRequest(ctx, requestId, body) {
  const result = await withTx(async (session) => {
    const request = await AgentStockRequest.findOne({ _id: requestId, status: 'Pending' }).session(session);
    if (!request) throw E.conflict('This stock request was already reviewed or no longer exists.');
    const approverScope = scopedAgent(ctx, request.staffId, 'agentInventory', 'approve');
    if (approverScope && id(approverScope) !== id(request.staffId)) throw E.forbidden('You can approve stock only within your assigned employee scope.');
    if (body.decision === 'reject') {
      request.status = 'Rejected'; request.reviewNote = body.note || ''; request.reviewedBy = ctx.user._id; request.reviewedAt = new Date();
      await request.save({ session });
      await audit(ctx, { action: 'agent_stock.request_rejected', module: 'agentInventory', recordId: request._id, newValue: { staffId: request.staffId, note: request.reviewNote } }, session);
      return { id: request._id, status: request.status };
    }
    const costMap = new Map((body.costs || []).map((c) => [c.itemKey, c.unitCost]));
    for (const line of request.lines) {
      let unitCost = costMap.has(line.itemKey) ? costMap.get(line.itemKey) : null;
      if (unitCost === null && line.kind === 'product') {
        const v = await ProductVariant.findById(line.variantId).select('costPrice').session(session).lean();
        if (v && Number.isFinite(Number(v.costPrice))) unitCost = Number(v.costPrice);
      }
      if (unitCost === null) throw E.badRequest(`Set the approved cost price for ${line.name} before approving.`);
      const existing = await AgentStock.findOne({ staffId: request.staffId, itemKey: line.itemKey }).session(session);
      const before = existing?.quantity || 0;
      const after = before + line.quantity;
      const blendedCost = weightedAverageCost(before, existing?.unitCost, line.quantity, unitCost);
      await AgentStock.updateOne(
        { staffId: request.staffId, itemKey: line.itemKey },
        { $set: { kind: line.kind, variantId: line.variantId, productId: line.productId, name: line.name, sku: line.sku, image: line.image, unitCost: blendedCost, lastMovementAt: new Date() }, $inc: { quantity: line.quantity }, $setOnInsert: { staffId: request.staffId, itemKey: line.itemKey } },
        { upsert: true, session },
      );
      await AgentStockMovement.create([{
        staffId: request.staffId, itemKey: line.itemKey, kind: line.kind, name: line.name, variantId: line.variantId,
        delta: line.quantity, before, after, unitCost, type: 'admin_issue', refKind: 'AgentStockRequest', refId: request._id,
        note: body.note || 'Admin approved agent stock', by: ctx.user._id,
      }], { session });
    }
    request.status = 'Approved'; request.reviewNote = body.note || ''; request.reviewedBy = ctx.user._id; request.reviewedAt = new Date();
    await request.save({ session });
    await audit(ctx, { action: 'agent_stock.issued', module: 'agentInventory', recordId: request._id, newValue: { staffId: request.staffId, lines: request.lines.length, approvedCosts: [...costMap] } }, session);
    return { id: request._id, status: request.status };
  });
  return { request: result };
}

async function createSale(ctx, body, requestKey) {
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden();
  const linesIn = mergeLines(body.lines);
  const exposeProfit = canViewProfit(ctx.perms);
  const exposeCosts = canViewCosts(ctx.perms);
  const soldAt = body.soldAt || new Date();
  return withIdempotency({ scope: 'agent-sale:create', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { staffId, body, visibility: { exposeProfit, exposeCosts } } }, async (session) => {
    const saleNumber = await nextNumber('agent-sale', 'ASL', 6);
    await assertPeriodOpen(periodForDate(soldAt), session);
    const lines = [];
    for (const line of linesIn) {
      const stock = await AgentStock.findOne({ staffId, itemKey: line.itemKey }).session(session);
      if (!stock || stock.quantity - stock.reserved < line.quantity) throw E.conflict(`Insufficient available stock for ${stock?.name || line.itemKey}.`);
      const updated = await AgentStock.findOneAndUpdate(
        { _id: stock._id, $expr: { $gte: [{ $subtract: ['$quantity', '$reserved'] }, line.quantity] } },
        { $inc: { quantity: -line.quantity }, $set: { lastMovementAt: new Date() } },
        { new: true, session },
      );
      if (!updated) throw E.conflict(`Stock changed while saving ${stock.name}. Please review the quantity and try again.`);
      const unitCost = asNumber(stock.unitCost);
      const unitPrice = asNumber(line.unitPrice);
      const lineCost = unitCost * line.quantity;
      const lineTotal = unitPrice * line.quantity;
      const lineProfit = lineTotal - lineCost;
      const staffProfitUnit = await resolveProductProfit(stock, session);
      const staffProfit = staffProfitUnit === null ? null : staffProfitUnit * line.quantity;
      lines.push({ itemKey: stock.itemKey, kind: stock.kind, variantId: stock.variantId, productId: stock.productId, name: stock.name, sku: stock.sku, image: stock.image, quantity: line.quantity, unitCost, unitPrice, lineCost, lineTotal, lineProfit, staffProfitUnit, staffProfit });
      await AgentStockMovement.create([{
        staffId, itemKey: stock.itemKey, kind: stock.kind, name: stock.name, variantId: stock.variantId,
        delta: -line.quantity, before: stock.quantity, after: updated.quantity, unitCost,
        type: 'sale', refKind: 'AgentSale', note: `Direct sale ${saleNumber}`, by: ctx.user._id,
      }], { session });
    }
    const revenue = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    const cost = lines.reduce((sum, l) => sum + l.lineCost, 0);
    const profit = revenue - cost;
    const staffProfitConfigured = lines.every((line) => line.staffProfit !== null && line.staffProfit !== undefined);
    const staffProfit = staffProfitConfigured ? lines.reduce((sum, line) => sum + line.staffProfit, 0) : null;
    const staffMargin = staffProfitConfigured ? pct(staffProfit, revenue) : null;
    const amountReceived = body.amountReceived === undefined ? revenue : asNumber(body.amountReceived);
    if (amountReceived > revenue) throw E.badRequest('Amount received cannot exceed sale total.');
    const paymentStatus = amountReceived >= revenue ? 'Paid' : amountReceived > 0 ? 'Partially Paid' : 'Pending';
    const customerPhone = normalizePhone(body.customer.phone);
    const customerEmail = String(body.customer.email || '').trim().toLowerCase();
    const customerName = String(body.customer.name || '').trim();
    let customerRecord = await Customer.findOne({
      phone: customerPhone, storeId: 'main', isDeleted: false,
    }).session(session);
    if (!customerRecord && customerEmail) {
      customerRecord = await Customer.findOne({
        email: customerEmail, storeId: 'main', isDeleted: false,
      }).session(session);
    }
    if (customerRecord) {
      const customerPatch = { name: customerName };
      if (!customerRecord.phone) customerPatch.phone = customerPhone;
      if (customerEmail) customerPatch.email = customerEmail;
      await Customer.updateOne({ _id: customerRecord._id }, { $set: customerPatch }, { session });
      customerRecord = await Customer.findById(customerRecord._id).session(session);
    } else {
      const [createdCustomer] = await Customer.create([{
        name: customerName, phone: customerPhone,
        ...(customerEmail ? { email: customerEmail } : {}),
        storeId: 'main',
      }], { session });
      customerRecord = createdCustomer;
    }
    if (customerEmail) {
      const seenAt = new Date();
      await CustomerEmail.updateOne(
        { email: customerEmail, storeId: 'main' },
        {
          $set: { name: customerName, customerId: customerRecord._id, lastSeenAt: seenAt },
          $setOnInsert: {
            email: customerEmail, source: 'staff-sale',
            consentStatus: 'not_consented', firstSeenAt: seenAt,
          },
        },
        { upsert: true, session },
      );
    }
    const [sale] = await AgentSale.create([{
      saleNumber, staffId, customerId: customerRecord._id,
      customer: { name: customerName, phone: customerPhone, ...(customerEmail ? { email: customerEmail } : {}) },
      lines, saleType: body.saleType || 'product', dealName: body.saleType === 'deal' ? body.dealName : '',
      revenue, cost, profit, margin: pct(profit, revenue), staffProfit, staffMargin, staffProfitConfigured, paymentStatus, amountReceived,
      note: body.note || '', soldAt, createdBy: ctx.user._id,
    }], { session });
    await Customer.updateOne(
      { _id: customerRecord._id, storeId: 'main', isDeleted: false },
      { $inc: { 'stats.ordersCount': 1, 'stats.totalSpent': revenue }, $max: { 'stats.lastOrderAt': soldAt } },
      { session },
    );
    await createForSaleCommission(sale, ctx, session);
    await audit(ctx, { action: 'agent_sale.created', module: 'agentSales', recordId: sale._id, newValue: { saleNumber, revenue, cost, profit, customerId: String(customerRecord._id) } }, session);
    return { sale: { id: sale._id, saleNumber, saleType: sale.saleType, dealName: sale.dealName, lines: visibleStockLines(lines, ctx.perms), revenue, ...(exposeCosts ? { cost } : {}), ...(exposeProfit ? { profit, margin: sale.margin } : {}), staffProfit, staffMargin, staffProfitConfigured, paymentStatus, amountReceived, soldAt: sale.soldAt } };
  });
}


async function updateMyStock(ctx, body) {
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden('This account is not linked to a staff profile.');
  return withTx(async (session) => {
    const stock = await AgentStock.findOne({ staffId, itemKey: body.itemKey }).session(session);
    if (!stock) throw E.notFound('This item is not assigned to your inventory.');
    if (body.countedQuantity < (stock.reserved || 0)) throw E.conflict('The count cannot be lower than stock reserved for a pending transfer.');
    const before = Number(stock.quantity || 0);
    const delta = body.countedQuantity - before;
    if (delta === 0) return { adjustment: { itemKey: stock.itemKey, before, after: before, delta: 0, unchanged: true } };
    const updated = await AgentStock.findOneAndUpdate(
      { _id: stock._id, staffId, quantity: before, reserved: { $lte: body.countedQuantity } },
      { $set: { quantity: body.countedQuantity, lastMovementAt: new Date() } },
      { new: true, session },
    );
    if (!updated) throw E.conflict('Your stock changed while saving. Refresh and try again.');
    await AgentStockMovement.create([{
      staffId, itemKey: stock.itemKey, kind: stock.kind, name: stock.name, variantId: stock.variantId,
      delta, before, after: updated.quantity, unitCost: stock.unitCost,
      type: 'adjustment', refKind: 'Manual', note: body.note || 'Staff stock count update', by: ctx.user._id,
    }], { session });
    await audit(ctx, {
      action: 'agent_stock.self_reconciled', module: 'agentInventory', recordId: stock._id,
      newValue: { itemKey: stock.itemKey, before, after: updated.quantity, delta, note: body.note || '' },
    }, session);
    return { adjustment: { itemKey: stock.itemKey, before, after: updated.quantity, delta } };
  });
}

async function myOverview(ctx) {
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden('This account is not linked to a staff profile.');
  const now = new Date();
  const period = periodForDate(now);
  const [year, month] = period.split('-').map(Number);
  const from = new Date(Date.UTC(year, month - 1, 1) - 5 * 60 * 60 * 1000);
  const to = new Date(Date.UTC(year, month, 1) - 5 * 60 * 60 * 1000);
  const [stockRows, totalsRows, recentRows] = await Promise.all([
    AgentStock.find({ staffId }).sort({ kind: 1, name: 1 }).limit(500).lean(),
    AgentSale.aggregate([
      { $match: { staffId, soldAt: { $gte: from, $lt: to } } },
      { $group: {
        _id: null, sales: { $sum: 1 }, units: { $sum: { $reduce: { input: { $ifNull: ['$lines', []] }, initialValue: 0, in: { $add: ['$value', '$this.quantity'] } } } },
        revenue: { $sum: '$revenue' },
        configuredProfit: { $sum: { $cond: [{ $eq: ['$staffProfitConfigured', true] }, { $ifNull: ['$staffProfit', 0] }, 0] } },
        unconfiguredSales: { $sum: { $cond: [{ $eq: ['$staffProfitConfigured', true] }, 0, 1] } },
      } },
    ]),
    AgentSale.find({ staffId }).sort({ soldAt: -1 }).limit(8).lean(),
  ]);
  const total = totalsRows[0] || {};
  const revenue = Number(total.revenue || 0);
  const staffProfit = Number(total.configuredProfit || 0);
  const profitComplete = Number(total.unconfiguredSales || 0) === 0;
  return {
    period, staffId,
    stock: stockRows.map((row) => stockShape(row, false)),
    overview: {
      sales: total.sales || 0, units: total.units || 0, revenue,
      staffProfit, profitPercent: revenue > 0 ? pct(staffProfit, revenue) : 0,
      profitComplete, unconfiguredSales: total.unconfiguredSales || 0,
    },
    recentSales: recentRows.map((row) => ({
      id: row._id, saleNumber: row.saleNumber, saleType: row.saleType || 'product',
      dealName: row.dealName || '', revenue: row.revenue, staffProfit: row.staffProfit ?? null,
      staffMargin: row.staffMargin ?? null, staffProfitConfigured: !!row.staffProfitConfigured,
      paymentStatus: row.paymentStatus, soldAt: row.soldAt,
      lines: (row.lines || []).map((line) => ({ name: line.name, quantity: line.quantity, unitPrice: line.unitPrice, lineTotal: line.lineTotal })),
    })),
  };
}

async function listSales(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'agentSales', 'view');
  const filter = { ...dateFilter(query.from, query.to, 'soldAt') };
  if (staffId) filter.staffId = staffId;
  if (query.q) {
    const r = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ saleNumber: r }, { 'customer.name': r }, { 'customer.phone': r }];
  }
  if (query.status) filter.paymentStatus = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    AgentSale.find(filter).populate('staffId', 'name').sort({ soldAt: -1 }).skip(skip).limit(limit).lean(),
    AgentSale.countDocuments(filter),
  ]);
  const exposeProfit = canViewProfit(ctx.perms);
  const exposeCosts = canViewCosts(ctx.perms);
  return {
    sales: rows.map((row) => {
      const { cost, profit, margin, lines, staffProfit, staffMargin, staffProfitConfigured, ...safe } = row;
      return {
        ...safe, id: row._id, staffName: row.staffId?.name || '', staffId: row.staffId?._id || row.staffId,
        lines: visibleStockLines(lines, ctx.perms),
        ...(exposeCosts ? { cost } : {}), ...(exposeProfit ? { profit, margin } : {}),
        ...(id(row.staffId?._id || row.staffId) === id(currentAgent(ctx)) ? { staffProfit: staffProfit ?? null, staffMargin: staffMargin ?? null, staffProfitConfigured: !!staffProfitConfigured, saleType: row.saleType || 'product', dealName: row.dealName || '' } : {}),
      };
    }),
    canSeeProfit: exposeProfit, canSeeCosts: exposeCosts, pagination: pageMeta(total, page, limit),
  };
}

async function monthlyReport(ctx, query) {
  const exposeProfit = canViewProfit(ctx.perms);
  const exposeCosts = canViewCosts(ctx.perms);
  const includeFranchise = granted(ctx.perms, 'franchiseSupplies', 'view');
  const now = new Date();
  const from = query.from || new Date(now.getFullYear(), now.getMonth(), 1);
  const to = query.to || new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const salesStaffId = scopedAgent(ctx, query.staffId, 'agentSales', 'view');
  const franchiseStaffId = includeFranchise
    ? scopedAgent(ctx, query.staffId, 'franchiseSupplies', 'view')
    : null;
  const match = { soldAt: { $gte: from, $lt: to } };
  const franchiseMatch = { suppliedAt: { $gte: from, $lt: to } };
  if (salesStaffId) match.staffId = salesStaffId;
  if (franchiseStaffId) franchiseMatch.agentStaffId = franchiseStaffId;
  const [direct, wholesale, directByAgent, wholesaleByAgent] = await Promise.all([
    AgentSale.aggregate([{ $match: match }, { $group: { _id: null, sales: { $sum: 1 }, units: { $sum: { $sum: '$lines.quantity' } }, revenue: { $sum: '$revenue' }, cost: { $sum: '$cost' }, profit: { $sum: '$profit' }, customers: { $addToSet: '$customer.phone' } } }]),
    includeFranchise ? FranchiseSupply.aggregate([{ $match: franchiseMatch }, { $group: { _id: null, supplies: { $sum: 1 }, units: { $sum: { $sum: '$lines.quantity' } }, revenue: { $sum: '$revenue' }, cost: { $sum: '$cost' }, profit: { $sum: '$profit' }, outstanding: { $sum: '$balanceDue' }, paid: { $sum: '$paidAmount' } } }]) : Promise.resolve([]),
    AgentSale.aggregate([{ $match: match }, { $group: { _id: '$staffId', sales: { $sum: 1 }, revenue: { $sum: '$revenue' }, cost: { $sum: '$cost' }, profit: { $sum: '$profit' }, customers: { $addToSet: '$customer.phone' } } }]),
    includeFranchise ? FranchiseSupply.aggregate([{ $match: franchiseMatch }, { $group: { _id: '$agentStaffId', supplies: { $sum: 1 }, revenue: { $sum: '$revenue' }, cost: { $sum: '$cost' }, profit: { $sum: '$profit' }, outstanding: { $sum: '$balanceDue' }, paid: { $sum: '$paidAmount' } } }]) : Promise.resolve([]),
  ]);
  const a = direct[0] || {}, b = wholesale[0] || {};
  const franchise = includeFranchise ? b : {};
  const revenue = (a.revenue || 0) + (franchise.revenue || 0);
  const cost = (a.cost || 0) + (franchise.cost || 0);
  const profit = (a.profit || 0) + (franchise.profit || 0);
  const performanceMap = new Map();
  for (const row of directByAgent) performanceMap.set(id(row._id), {
    staffId: row._id, directSales: row.sales || 0, directRevenue: row.revenue || 0,
    directCost: row.cost || 0, directProfit: row.profit || 0, customers: row.customers?.length || 0,
    franchiseSupplies: 0, franchiseRevenue: 0, franchiseCost: 0, franchiseProfit: 0, outstanding: 0, paid: 0,
  });
  for (const row of wholesaleByAgent) {
    const key = id(row._id);
    const current = performanceMap.get(key) || {
      staffId: row._id, directSales: 0, directRevenue: 0, directCost: 0, directProfit: 0, customers: 0,
      franchiseSupplies: 0, franchiseRevenue: 0, franchiseCost: 0, franchiseProfit: 0, outstanding: 0, paid: 0,
    };
    Object.assign(current, {
      franchiseSupplies: row.supplies || 0, franchiseRevenue: row.revenue || 0, franchiseCost: row.cost || 0,
      franchiseProfit: row.profit || 0, outstanding: row.outstanding || 0, paid: row.paid || 0,
    });
    performanceMap.set(key, current);
  }
  const performanceIds = [...performanceMap.values()].map((row) => row.staffId);
  const staffNames = await Staff.find({ _id: { $in: performanceIds } }).select('name').lean();
  const namesById = new Map(staffNames.map((row) => [id(row._id), row.name]));
  const agentPerformance = [...performanceMap.values()].map((row) => {
    const agentRevenue = row.directRevenue + row.franchiseRevenue;
    const agentCost = row.directCost + row.franchiseCost;
    const agentProfit = row.directProfit + row.franchiseProfit;
    return { ...row, staffName: namesById.get(id(row.staffId)) || 'Employee', revenue: agentRevenue, cost: agentCost, profit: agentProfit, margin: pct(agentProfit, agentRevenue) };
  }).sort((x, y) => y.profit - x.profit);
  const safePerformance = exposeProfit ? visibleAgentPerformance(agentPerformance, ctx.perms) : undefined;
  return {
    range: { from, to }, canSeeProfit: exposeProfit, canSeeCosts: exposeCosts,
    direct: { sales: a.sales || 0, units: a.units || 0, customers: a.customers?.length || 0, revenue: a.revenue || 0, ...(exposeCosts ? { cost: a.cost || 0 } : {}), ...(exposeProfit ? { profit: a.profit || 0 } : {}) },
    franchise: { supplies: franchise.supplies || 0, units: franchise.units || 0, revenue: franchise.revenue || 0, ...(exposeCosts ? { cost: franchise.cost || 0 } : {}), ...(exposeProfit ? { profit: franchise.profit || 0 } : {}), paid: includeFranchise ? (franchise.paid || 0) : 0, outstanding: includeFranchise ? (franchise.outstanding || 0) : 0 },
    total: { revenue, ...(exposeCosts ? { cost } : {}), ...(exposeProfit ? { profit, margin: pct(profit, revenue) } : {}) },
    ...(exposeProfit ? { agentPerformance: safePerformance } : {}),
  };
}

async function listTransferRecipients(ctx) {
  const active = await Staff.find({ status: 'Active', isDeleted: false }).populate('roleId').populate('userId', 'email username').sort({ name: 1 }).limit(500).lean();
  const { resolve } = require('../middleware/permissions');
  const recipients = active.filter((staff) => {
    if (id(staff._id) === id(currentAgent(ctx))) return false;
    const permissions = resolve({ role: staff.roleId, staff });
    return permissions.can('agentInventory', 'view') && permissions.can('stockTransfers', 'receive');
  }).map((staff) => ({
    id: staff._id, name: staff.name, username: staff.userId?.username || '', role: staff.roleId?.name || '',
  }));
  return { employees: recipients };
}

async function listTransfers(ctx, query) {
  const all = hasAll(ctx, 'stockTransfers', 'view');
  const filter = {};
  if (all && query.staffId) filter.$or = [{ fromStaffId: query.staffId }, { toStaffId: query.staffId }];
  else if (!all) filter.$or = [{ fromStaffId: currentAgent(ctx) }, { toStaffId: currentAgent(ctx) }];
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    AgentStockTransfer.find(filter).populate('fromStaffId', 'name').populate('toStaffId', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    AgentStockTransfer.countDocuments(filter),
  ]);
  return {
    transfers: rows.map((row) => {
      const { lines, ...safe } = row;
      return {
        ...safe, id: row._id,
        fromName: row.fromStaffId?.name || '', fromStaffId: row.fromStaffId?._id || row.fromStaffId,
        toName: row.toStaffId?.name || '', toStaffId: row.toStaffId?._id || row.toStaffId,
        lines: visibleStockLines(lines, ctx.perms),
      };
    }),
    pagination: pageMeta(total, page, limit),
  };
}

async function createTransfer(ctx, body, requestKey) {
  const fromStaffId = currentAgent(ctx);
  if (!fromStaffId || id(fromStaffId) === id(body.toStaffId)) throw E.badRequest('Choose another active employee to receive the stock.');
  const toStaff = await Staff.findOne({ _id: body.toStaffId, status: 'Active', isDeleted: false });
  if (!toStaff) throw E.notFound('Receiving employee is not active.');
  const receiverRole = await Role.findById(toStaff.roleId);
  const receiverPerms = require('../middleware/permissions').resolve({ role: receiverRole, staff: toStaff });
  if (!receiverPerms.can('agentInventory', 'view') || !receiverPerms.can('stockTransfers', 'receive')) throw E.forbidden('The receiving employee must have Agent Inventory view and Stock Transfer receive access.');
  const linesIn = mergeLines(body.lines);
  const exposeCosts = canViewCosts(ctx.perms);
  return withIdempotency({ scope: 'agent-stock-transfer:create', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { fromStaffId, body, exposeCosts } }, async (session) => {
    const transferNumber = await nextNumber('agent-transfer', 'AFT', 6);
    const lines = [];
    for (const line of linesIn) {
      const stock = await AgentStock.findOne({ staffId: fromStaffId, itemKey: line.itemKey }).session(session);
      if (!stock || stock.quantity - stock.reserved < line.quantity) throw E.conflict(`Not enough available stock for ${stock?.name || line.itemKey}.`);
      const changed = await AgentStock.updateOne(
        { _id: stock._id, $expr: { $gte: [{ $subtract: ['$quantity', '$reserved'] }, line.quantity] } },
        { $inc: { reserved: line.quantity } }, { session },
      );
      if (!changed.modifiedCount) throw E.conflict('Stock changed while preparing this transfer. Try again.');
      lines.push({ itemKey: stock.itemKey, kind: stock.kind, variantId: stock.variantId, productId: stock.productId, name: stock.name, sku: stock.sku, image: stock.image, quantity: line.quantity, unitCost: stock.unitCost });
    }
    const [transfer] = await AgentStockTransfer.create([{
      transferNumber, fromStaffId, toStaffId: toStaff._id, lines, note: body.note || '', createdBy: ctx.user._id,
    }], { session });
    await audit(ctx, { action: 'agent_stock.transfer_requested', module: 'stockTransfers', recordId: transfer._id, newValue: { transferNumber, toStaffId: toStaff._id, lines: lines.length } }, session);
    return { transfer: { id: transfer._id, transferNumber, status: transfer.status, lines: visibleStockLines(lines, ctx.perms) } };
  });
}

async function decideTransfer(ctx, transferId, body) {
  return withTx(async (session) => {
    const transfer = await AgentStockTransfer.findOne({ _id: transferId, status: 'Pending' }).session(session);
    if (!transfer) throw E.conflict('This transfer is no longer pending.');
    const receiving = id(transfer.toStaffId) === id(currentAgent(ctx));
    const administrator = hasAll(ctx, 'stockTransfers', 'approve');
    if (!receiving && !administrator) throw E.forbidden('Only the receiving employee or an authorized administrator can confirm this transfer.');
    for (const line of transfer.lines) {
      const source = await AgentStock.findOne({ staffId: transfer.fromStaffId, itemKey: line.itemKey }).session(session);
      if (!source || source.reserved < line.quantity || source.quantity < line.quantity) throw E.conflict('The reserved sender stock is inconsistent. Contact an administrator.');
      if (body.decision === 'accept') {
        const sourceAfter = await AgentStock.findOneAndUpdate(
          { _id: source._id, reserved: { $gte: line.quantity }, quantity: { $gte: line.quantity } },
          { $inc: { quantity: -line.quantity, reserved: -line.quantity }, $set: { lastMovementAt: new Date() } },
          { new: true, session },
        );
        if (!sourceAfter) throw E.conflict('Sender stock changed during acceptance.');
        const target = await AgentStock.findOne({ staffId: transfer.toStaffId, itemKey: line.itemKey }).session(session);
        const beforeTarget = target?.quantity || 0;
        const targetCost = weightedAverageCost(beforeTarget, target?.unitCost, line.quantity, line.unitCost);
        await AgentStock.updateOne(
          { staffId: transfer.toStaffId, itemKey: line.itemKey },
          { $set: { kind: line.kind, variantId: line.variantId, productId: line.productId, name: line.name, sku: line.sku, image: line.image, unitCost: targetCost, lastMovementAt: new Date() }, $inc: { quantity: line.quantity }, $setOnInsert: { staffId: transfer.toStaffId, itemKey: line.itemKey } },
          { upsert: true, session },
        );
        await AgentStockMovement.create([
          { staffId: transfer.fromStaffId, itemKey: line.itemKey, kind: line.kind, name: line.name, variantId: line.variantId, delta: -line.quantity, before: source.quantity, after: sourceAfter.quantity, unitCost: line.unitCost, type: 'transfer_out', refKind: 'AgentStockTransfer', refId: transfer._id, note: transfer.transferNumber, by: ctx.user._id },
          { staffId: transfer.toStaffId, itemKey: line.itemKey, kind: line.kind, name: line.name, variantId: line.variantId, delta: line.quantity, before: beforeTarget, after: beforeTarget + line.quantity, unitCost: line.unitCost, type: 'transfer_in', refKind: 'AgentStockTransfer', refId: transfer._id, note: transfer.transferNumber, by: ctx.user._id },
        ], { session });
      } else {
        await AgentStock.updateOne({ _id: source._id, reserved: { $gte: line.quantity } }, { $inc: { reserved: -line.quantity } }, { session });
      }
    }
    transfer.status = body.decision === 'accept' ? 'Accepted' : 'Rejected';
    transfer.decisionNote = body.note || '';
    transfer.decidedBy = ctx.user._id;
    transfer.decidedAt = new Date();
    await transfer.save({ session });
    await audit(ctx, { action: 'agent_stock.transfer_' + body.decision, module: 'stockTransfers', recordId: transfer._id, newValue: { status: transfer.status, decisionNote: transfer.decisionNote } }, session);
    return { transfer: { id: transfer._id, transferNumber: transfer.transferNumber, status: transfer.status } };
  });
}

async function createFranchise(ctx, body) {
  const agentStaffId = hasAll(ctx, 'franchises', 'create') && body.agentStaffId ? body.agentStaffId : currentAgent(ctx);
  if (!agentStaffId) throw E.forbidden();
  const owner = await Staff.findOne({ _id: agentStaffId, status: 'Active', isDeleted: false });
  if (!owner) throw E.notFound('Selected sales agent is not active.');
  const franchiseNumber = await nextNumber('afsana-franchise', 'AFR', 6);
  const franchise = await Franchise.create({
    franchiseNumber, agentStaffId, name: body.name, ownerName: body.ownerName, phone: normalizePhone(body.phone),
    email: body.email, address: body.address, city: body.city, notes: body.notes, createdBy: ctx.user._id,
  });
  await audit(ctx, { action: 'franchise.created', module: 'franchises', recordId: franchise._id, newValue: { franchiseNumber, name: franchise.name, agentStaffId } });
  return { franchise: { id: franchise._id, franchiseNumber, name: franchise.name, ownerName: franchise.ownerName, phone: franchise.phone, email: franchise.email, city: franchise.city, status: franchise.status } };
}

async function listFranchises(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'franchises', 'view');
  const filter = { isDeleted: false };
  if (staffId) filter.agentStaffId = staffId;
  if (query.status) filter.status = query.status;
  if (query.q) {
    const r = new RegExp(escapeRegex(query.q), 'i');
    filter.$or = [{ name: r }, { ownerName: r }, { phone: r }, { franchiseNumber: r }];
  }
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    Franchise.find(filter).populate('agentStaffId', 'name').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Franchise.countDocuments(filter),
  ]);
  return { franchises: rows.map((f) => ({ ...f, id: f._id, agentName: f.agentStaffId?.name || '', agentStaffId: f.agentStaffId?._id || f.agentStaffId })), pagination: pageMeta(total, page, limit) };
}

async function createFranchiseSupply(ctx, body, requestKey) {
  const agentStaffId = currentAgent(ctx);
  if (!agentStaffId) {
    throw E.forbidden('Link this account to an employee profile before creating a franchise supply.');
  }
  const exposeProfit = canViewProfit(ctx.perms);
  const exposeCosts = canViewCosts(ctx.perms);
  const suppliedAt = body.suppliedAt || new Date();
  return withIdempotency({ scope: 'franchise-supply:create', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { agentStaffId, body, visibility: { exposeProfit, exposeCosts } } }, async (session) => {
    const supplyNumber = await nextNumber('franchise-supply', 'AFS', 6);
    await assertPeriodOpen(periodForDate(suppliedAt), session);
    const franchise = await Franchise.findOne({ _id: body.franchiseId, agentStaffId, isDeleted: false, status: 'Active' }).session(session);
    if (!franchise) throw E.notFound('Franchise not found in your network.');
    const lines = [];
    for (const line of mergeLines(body.lines)) {
      const stock = await AgentStock.findOne({ staffId: agentStaffId, itemKey: line.itemKey }).session(session);
      if (!stock || stock.quantity - stock.reserved < line.quantity) throw E.conflict(`Insufficient stock for ${stock?.name || line.itemKey}.`);
      const updated = await AgentStock.findOneAndUpdate(
        { _id: stock._id, $expr: { $gte: [{ $subtract: ['$quantity', '$reserved'] }, line.quantity] } },
        { $inc: { quantity: -line.quantity }, $set: { lastMovementAt: new Date() } },
        { new: true, session },
      );
      if (!updated) throw E.conflict('Stock changed while creating the franchise supply.');
      const unitCost = asNumber(stock.unitCost);
      const unitPrice = asNumber(line.unitPrice);
      const lineCost = unitCost * line.quantity, lineTotal = unitPrice * line.quantity;
      lines.push({ itemKey: stock.itemKey, kind: stock.kind, variantId: stock.variantId, productId: stock.productId, name: stock.name, sku: stock.sku, image: stock.image, quantity: line.quantity, unitCost, unitPrice, lineCost, lineTotal, lineProfit: lineTotal - lineCost });
      await AgentStockMovement.create([{
        staffId: agentStaffId, itemKey: stock.itemKey, kind: stock.kind, name: stock.name, variantId: stock.variantId,
        delta: -line.quantity, before: stock.quantity, after: updated.quantity, unitCost, type: 'franchise_supply',
        refKind: 'FranchiseSupply', note: supplyNumber, by: ctx.user._id,
      }], { session });
      const existing = await FranchiseStock.findOne({ franchiseId: franchise._id, itemKey: stock.itemKey }).session(session);
      await FranchiseStock.updateOne(
        { franchiseId: franchise._id, itemKey: stock.itemKey },
        { $set: { agentStaffId, kind: stock.kind, variantId: stock.variantId, name: stock.name, unitCost: unitPrice }, $inc: { quantity: line.quantity }, $setOnInsert: { franchiseId: franchise._id, itemKey: stock.itemKey } },
        { upsert: true, session },
      );
    }
    const revenue = lines.reduce((sum, line) => sum + line.lineTotal, 0);
    const cost = lines.reduce((sum, line) => sum + line.lineCost, 0);
    const profit = revenue - cost;
    const paidAmount = asNumber(body.paidAmount);
    if (paidAmount > revenue) throw E.badRequest('Paid amount cannot exceed the supply total.');
    const balanceDue = revenue - paidAmount;
    const [supply] = await FranchiseSupply.create([{
      supplyNumber, agentStaffId, franchiseId: franchise._id, lines, revenue, cost, profit, margin: pct(profit, revenue),
      paidAmount, balanceDue, paymentStatus: balanceDue <= 0 ? 'Paid' : paidAmount > 0 ? 'Partially Paid' : 'Unpaid',
      suppliedAt, note: body.note || '',
      createdBy: ctx.user._id,
      payments: paidAmount > 0 ? [{ amount: paidAmount, method: 'Cash', receivedBy: ctx.user._id }] : [],
    }], { session });
    await audit(ctx, { action: 'franchise.supply_created', module: 'franchiseSupplies', recordId: supply._id, newValue: { supplyNumber, franchiseId: franchise._id, revenue, cost, profit, balanceDue } }, session);
    return { supply: { id: supply._id, supplyNumber, revenue, ...(exposeCosts ? { cost } : {}), ...(exposeProfit ? { profit, margin: supply.margin } : {}), paidAmount, balanceDue, paymentStatus: supply.paymentStatus, lines: visibleStockLines(lines, ctx.perms) } };
  });
}

async function listFranchiseSupplies(ctx, query) {
  const staffId = scopedAgent(ctx, query.staffId, 'franchiseSupplies', 'view');
  const filter = { ...dateFilter(query.from, query.to, 'suppliedAt') };
  if (staffId) filter.agentStaffId = staffId;
  if (query.franchiseId) filter.franchiseId = query.franchiseId;
  if (query.status) filter.paymentStatus = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    FranchiseSupply.find(filter).populate('franchiseId', 'name franchiseNumber').populate('agentStaffId', 'name').sort({ suppliedAt: -1 }).skip(skip).limit(limit).lean(),
    FranchiseSupply.countDocuments(filter),
  ]);
  const exposeProfit = canViewProfit(ctx.perms);
  const exposeCosts = canViewCosts(ctx.perms);
  return {
    supplies: rows.map((row) => {
      const { cost, profit, margin, lines, ...safe } = row;
      return {
        ...safe, id: row._id, franchiseName: row.franchiseId?.name || '', franchiseNumber: row.franchiseId?.franchiseNumber || '',
        agentName: row.agentStaffId?.name || '', franchiseId: row.franchiseId?._id || row.franchiseId,
        agentStaffId: row.agentStaffId?._id || row.agentStaffId, lines: visibleStockLines(lines, ctx.perms),
        ...(exposeCosts ? { cost } : {}), ...(exposeProfit ? { profit, margin } : {}),
      };
    }),
    canSeeProfit: exposeProfit, canSeeCosts: exposeCosts, pagination: pageMeta(total, page, limit),
  };
}

async function addFranchisePayment(ctx, supplyId, body, requestKey) {
  // Include the current scope in the replay fingerprint so a later role/scope change
  // cannot replay a result from a record that is no longer visible to this account.
  const scopedStaffId = scopedAgent(ctx, null, 'franchiseSupplies', 'edit');
  return withIdempotency({ scope: 'franchise-payment:add', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { supplyId, body, scopedStaffId: id(scopedStaffId) } }, async (session) => {
    const filter = { _id: supplyId };
    if (scopedStaffId) filter.agentStaffId = scopedStaffId;
    const supply = await FranchiseSupply.findOne(filter).session(session);
    if (!supply) throw E.notFound('Franchise supply record not found.');
    if (body.amount > supply.balanceDue) throw E.badRequest('Payment cannot exceed the outstanding balance.');
    supply.paidAmount += body.amount;
    supply.balanceDue = Math.max(0, supply.revenue - supply.paidAmount);
    supply.paymentStatus = supply.balanceDue <= 0 ? 'Paid' : 'Partially Paid';
    supply.payments.push({ amount: body.amount, method: body.method, reference: body.reference, receivedBy: ctx.user._id });
    await supply.save({ session });
    await audit(ctx, { action: 'franchise.payment_received', module: 'franchiseSupplies', recordId: supply._id, newValue: { amount: body.amount, paidAmount: supply.paidAmount, balanceDue: supply.balanceDue } }, session);
    return { supply: { id: supply._id, paidAmount: supply.paidAmount, balanceDue: supply.balanceDue, paymentStatus: supply.paymentStatus } };
  });
}

function canManageAllTeamRooms(ctx) {
  return hasAll(ctx, 'teamRoom', 'create') || hasAll(ctx, 'teamRoom', 'edit');
}

async function ensureDefaultTeamRoom(ctx) {
  const staffId = currentAgent(ctx);
  if (!staffId || !ctx.staff?.name) {
    throw E.forbidden('Link this account to an active employee profile to use Team Room.');
  }
  let room = await TeamRoom.findOne({ isDefault: true });
  if (!room) {
    const members = await Staff.find({ isDeleted: false, status: 'Active' }).distinct('_id');
    room = await TeamRoom.create({ name: 'AFSANA Team', description: 'Shared internal team room', isDefault: true, members, createdBy: ctx.user._id });
  } else if (!(room.members || []).some((m) => id(m) === id(staffId))) {
    await TeamRoom.updateOne({ _id: room._id }, { $addToSet: { members: staffId } });
    room = await TeamRoom.findById(room._id);
  }
  return room;
}

async function listTeamContacts(ctx) {
  const staffId = currentAgent(ctx);
  if (!staffId || !ctx.staff?.name) {
    throw E.forbidden('Link this account to an active employee profile to use Team Room.');
  }
  const storeId = String(ctx.user?.storeId || 'main');
  const active = await Staff.find({ storeId, isDeleted: false, status: 'Active' })
    .select('_id name avatarUrl jobTitle department')
    .sort({ name: 1 })
    .limit(500)
    .lean();
  return {
    contacts: active
      .filter((staff) => id(staff._id) !== id(staffId))
      .map((staff) => ({
        id: id(staff._id),
        name: staff.name || 'Team member',
        avatarUrl: staff.avatarUrl || '',
        jobTitle: staff.jobTitle || '',
        department: staff.department || '',
      })),
  };
}

async function createTeamDirectRoom(ctx, body) {
  const staffId = currentAgent(ctx);
  if (!staffId || !ctx.staff?.name) {
    throw E.forbidden('Link this account to an active employee profile before starting a private chat.');
  }
  const otherStaffId = id(body.staffId);
  if (!otherStaffId || otherStaffId === id(staffId)) {
    throw E.badRequest('Choose another active employee to start a private chat.');
  }
  const storeId = String(ctx.user?.storeId || 'main');
  const targets = await Staff.find({
    _id: objectId(otherStaffId),
    storeId,
    isDeleted: false,
    status: 'Active',
  }).select('_id name').limit(1).lean();
  const target = targets[0];
  if (!target) throw E.notFound('The selected active employee could not be found.');

  const pair = [id(staffId), id(target._id)].sort();
  const directPairKey = pair.join(':');
  const filter = { storeId, isDirect: true, directPairKey };
  let room = await TeamRoom.findOne(filter).lean();
  let created = false;
  if (!room) {
    try {
      room = await TeamRoom.create({
        storeId,
        name: 'Direct ' + directPairKey,
        description: 'Private one-to-one conversation',
        isDirect: true,
        directPairKey,
        members: [staffId, target._id],
        createdBy: ctx.user._id,
      });
      created = true;
    } catch (error) {
      // If both employees start the conversation at once, the unique pair index
      // allows only one record; the other request reuses the record created first.
      if (error?.code !== 11000) throw error;
      room = await TeamRoom.findOne(filter).lean();
      if (!room) throw error;
    }
  }
  const actualMembers = (room.members || []).map(id);
  if (actualMembers.length !== 2 || !pair.every((memberId) => actualMembers.includes(memberId))) {
    throw E.conflict('This private conversation has inconsistent membership. Contact an administrator.');
  }
  if (created) {
    await audit(ctx, {
      action: 'team_direct_chat.created',
      module: 'teamRoom',
      recordId: room._id,
      newValue: { staffIds: pair },
    });
  }
  return { room: { id: id(room._id), isDirect: true, name: target.name || 'Private chat' } };
}

async function listTeamRooms(ctx) {
  await ensureDefaultTeamRoom(ctx);
  const manager = canManageAllTeamRooms(ctx);
  const staffId = currentAgent(ctx);
  // Team managers retain group-room oversight, but direct conversations remain
  // visible only to the two participating employees.
  const filter = manager
    ? { $or: [{ isDirect: { $ne: true } }, { isDirect: true, members: staffId }] }
    : { members: staffId };
  const rooms = await TeamRoom.find(filter).populate('members', 'name avatarUrl jobTitle').sort({ isDefault: -1, name: 1 }).lean();
  const usageRows = rooms.length ? await TeamMessage.aggregate([
    { $match: { roomId: { $in: rooms.map((room) => room._id) } } },
    { $unwind: '$attachments' },
    { $group: {
      _id: '$roomId',
      attachmentCount: { $sum: 1 },
      attachmentBytes: { $sum: { $ifNull: ['$attachments.size', 0] } },
    } },
  ]) : [];
  const usageByRoom = new Map(usageRows.map((row) => [id(row._id), row]));
  return { rooms: rooms.map((r) => {
    const memberProfiles = (r.members || []).map((member) => ({
      id: id(member._id), name: member.name || 'Team member',
      avatarUrl: member.avatarUrl || '', jobTitle: member.jobTitle || '',
    }));
    const isDirect = r.isDirect === true;
    const directPartner = isDirect
      ? memberProfiles.find((member) => member.id !== id(staffId)) || null
      : null;
    const usage = usageByRoom.get(id(r._id)) || {};
    return {
      id: r._id,
      name: isDirect ? (directPartner?.name || 'Private chat') : r.name,
      description: isDirect ? 'Private one-to-one conversation' : r.description,
      isDirect,
      directPartner,
      isDefault: r.isDefault,
      members: memberProfiles.length,
      memberProfiles,
      attachmentCount: Number(usage.attachmentCount || 0),
      attachmentBytes: Number(usage.attachmentBytes || 0),
      storageLimitBytes: 3 * 1024 * 1024,
      ...(manager && !isDirect ? { memberIds: (r.members || []).map((member) => id(member._id)) } : {}),
    };
  }) };
}

async function listTeamDirectory(ctx) {
  // Directory results are selected by the caller's create scope. Owners/managers
  // with all-scope access see every active employee; assigned users see themselves.
  const staffId = scopedAgent(ctx, null, 'teamRoom', 'create');
  const filter = { isDeleted: false, status: 'Active', ...(staffId ? { _id: staffId } : {}) };
  const active = await Staff.find(filter).populate('roleId').sort({ name: 1 }).limit(500).lean();
  const employees = active.map((staff) => ({
    id: staff._id,
    name: staff.name,
    avatarUrl: staff.avatarUrl || '',
    role: staff.roleId?.name || '',
    // Membership is the authority for an individual room. Team Room view on the
    // employee's role is not required once an owner adds them to that room.
    canJoin: true,
  }));
  return { employees, canManageAllRooms: hasAll(ctx, 'teamRoom', 'create') };
}

async function createTeamRoom(ctx, body) {
  const createScope = scopedAgent(ctx, null, 'teamRoom', 'create');
  const canAddAnyEmployee = hasAll(ctx, 'teamRoom', 'create');
  const requestedIds = (body.members || []).map(id).filter(Boolean);
  if (!canAddAnyEmployee && requestedIds.some((memberId) => memberId !== id(createScope))) {
    throw E.forbidden('You can add only employees within your assigned Team Room scope.');
  }
  const memberIds = [...new Set((canAddAnyEmployee
    ? [...requestedIds, id(currentAgent(ctx))]
    : [id(createScope)]).filter(Boolean))].map(objectId);
  if (!memberIds.length) throw E.badRequest('Select at least one active team member.');
  const active = await Staff.find({ _id: { $in: memberIds }, isDeleted: false, status: 'Active' })
    .select('_id').lean();
  if (active.length !== memberIds.length) throw E.badRequest('One or more selected employees are not active.');
  const room = await TeamRoom.create({ name: body.name, description: body.description || '', members: memberIds, createdBy: ctx.user._id });
  await audit(ctx, { action: 'team_room.created', module: 'teamRoom', recordId: room._id, newValue: { name: room.name, members: memberIds.length } });
  return { room: { id: room._id, name: room.name, description: room.description, members: memberIds.length } };
}

async function addTeamRoomMembers(ctx, roomId, body) {
  const createScopes = ctx.perms.can('teamRoom', 'create') || [];
  const editScopes = ctx.perms.can('teamRoom', 'edit') || [];
  const scopes = [...createScopes, ...editScopes];
  if (!scopes.length) throw E.forbidden('You do not have permission to add Team Room members.');
  const canAddAnyEmployee = scopes.some((scope) => scope.kind === 'all');
  const staffId = currentAgent(ctx);
  if (!canAddAnyEmployee && !staffId) {
    throw E.forbidden('Link this account to an employee profile before adding Team Room members.');
  }
  const requestedIds = [...new Set((body.members || []).map(id).filter(Boolean))];
  if (!requestedIds.length) throw E.badRequest('Select at least one active employee to add.');
  if (!canAddAnyEmployee && requestedIds.some((memberId) => memberId !== id(staffId))) {
    throw E.forbidden('You can add only your own employee profile within the assigned Team Room scope.');
  }
  const roomFilter = canAddAnyEmployee ? { _id: roomId } : { _id: roomId, members: staffId };
  const memberIds = requestedIds.map(objectId);
  // Resolve room access and active staff validation concurrently, then avoid a
  // second room read after the atomic $addToSet write.
  const [room, active] = await Promise.all([
    TeamRoom.findOne(roomFilter).lean(),
    Staff.find({ _id: { $in: memberIds }, isDeleted: false, status: 'Active' }).select('_id').lean(),
  ]);
  if (!room) throw E.notFound('Team group not found or outside your Team Room access.');
  if (room.isDirect) throw E.badRequest('Members cannot be added to a private one-to-one chat.');
  if (active.length !== memberIds.length) throw E.badRequest('One or more selected employees are not active.');
  await TeamRoom.updateOne({ _id: room._id }, { $addToSet: { members: { $each: memberIds } } });
  const combinedMembers = [...new Set([...(room.members || []).map(id), ...memberIds.map(id)])];
  await audit(ctx, {
    action: 'team_room.members_added',
    module: 'teamRoom',
    recordId: room._id,
    newValue: { addedStaffIds: memberIds, members: combinedMembers.length },
  });
  return {
    room: {
      id: room._id,
      name: room.name,
      description: room.description,
      members: combinedMembers.length,
      memberIds: combinedMembers,
    },
  };
}

async function getRoomForMember(ctx, roomId) {
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden('Link this account to an employee profile before opening a Team Room.');
  const accessFilter = canManageAllTeamRooms(ctx)
    ? { _id: roomId }
    : { _id: roomId, members: staffId };
  const room = await TeamRoom.findOne(accessFilter).lean();
  const isMember = !!room && (room.members || []).some((memberId) => id(memberId) === id(staffId));
  if (!room || (room.isDirect && !isMember)) {
    throw E.notFound('Team room not found or you are not a member.');
  }
  return room;
}

async function listTeamMessages(ctx, roomId, query) {
  const room = await getRoomForMember(ctx, roomId);
  const staffId = currentAgent(ctx);
  const readNow = query.read === true;
  const now = new Date();
  const filter = { roomId, hiddenFor: { $ne: staffId } };
  if (query.after) filter.updatedAt = { $gt: query.after };
  // Incremental sync returns only changed/new messages. The initial history is
  // capped and no longer runs a separate countDocuments query on every poll.
  const rows = await TeamMessage.find(filter).select('-attachments.data')
    .populate('authorStaffId', 'name avatarUrl')
    .sort(query.after ? { updatedAt: 1 } : { pinned: -1, createdAt: -1 })
    .limit(Math.min(100, Math.max(1, Number(query.limit) || 100)))
    .lean();
  const receiptOps = [];
  const messages = rows.map((m) => {
    const authorStaffId = m.authorStaffId?._id || m.authorStaffId;
    const receipts = (m.receipts || []).map((receipt) => ({ ...receipt }));
    if (id(authorStaffId) !== id(staffId)) {
      const receipt = receipts.find((item) => id(item.staffId) === id(staffId));
      if (!receipt) {
        const nextReceipt = { staffId, deliveredAt: now, readAt: readNow ? now : null };
        receipts.push(nextReceipt);
        receiptOps.push({
          updateOne: {
            filter: { _id: m._id, 'receipts.staffId': { $ne: staffId } },
            update: { $push: { receipts: nextReceipt } },
          },
        });
      } else if (readNow && !receipt.readAt) {
        receipt.readAt = now;
        receiptOps.push({
          updateOne: {
            filter: { _id: m._id, 'receipts.staffId': staffId, 'receipts.readAt': null },
            update: { $set: { 'receipts.$[receipt].readAt': now } },
            arrayFilters: [{ 'receipt.staffId': staffId, 'receipt.readAt': null }],
          },
        });
      }
    }
    return {
      id: m._id, roomId: m.roomId, authorStaffId,
      authorName: m.authorName || m.authorStaffId?.name || 'Team member',
      authorAvatarUrl: m.authorStaffId?.avatarUrl || '',
      kind: m.kind, text: m.deletedForEveryone ? '' : m.text,
      attachments: (m.attachments || []).map((file) => ({
        id: id(file._id), filename: file.filename, contentType: file.contentType, size: file.size,
      })),
      poll: m.poll ? {
        question: m.poll.question, allowMultiple: !!m.poll.allowMultiple,
        options: (m.poll.options || []).map((option) => ({
          id: id(option._id), text: option.text,
          votes: (option.voters || []).length,
          votedByMe: (option.voters || []).some((voterId) => id(voterId) === id(staffId)),
        })),
        totalVotes: (m.poll.options || []).reduce((total, option) => total + (option.voters || []).length, 0),
      } : null,
      reactions: (m.reactions || []).map((reaction) => ({
        staffId: id(reaction.staffId), emoji: reaction.emoji,
      })),
      pinned: m.pinned, createdAt: m.createdAt, updatedAt: m.updatedAt,
      recipientStaffIds: (m.recipientStaffIds || []).map(id),
      receipts: receipts.map((receipt) => ({
        staffId: id(receipt.staffId), deliveredAt: receipt.deliveredAt || null, readAt: receipt.readAt || null,
      })),
      editedAt: m.editedAt || null,
      deletedForEveryone: !!m.deletedForEveryone,
      sending: false,
    };
  });
  if (receiptOps.length) await TeamMessage.bulkWrite(receiptOps, { ordered: false });
  return { messages, syncAt: now.toISOString(), historyClearedAt: room.historyClearedAt || null };
}

const TEAM_CHAT_FILE_TYPES = new Set([
  'application/pdf', 'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain', 'text/csv',
  'image/jpeg', 'image/png', 'image/webp',
  'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4',
  'video/mp4', 'video/webm',
]);

function teamAttachmentFromBody(input) {
  if (!input) return null;
  if (!TEAM_CHAT_FILE_TYPES.has(input.contentType)) {
    throw E.badRequest('This file type is not supported in Team Room.');
  }
  if (typeof input.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.data)) {
    throw E.badRequest('The attachment could not be read.');
  }
  const data = Buffer.from(input.data, 'base64');
  if (!data.length || data.length > 3 * 1024 * 1024 || data.toString('base64') !== input.data) {
    throw E.badRequest('Team Room files must be 3 MB or smaller.');
  }
  const filename = String(input.filename || 'attachment')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 160) || 'attachment';
  return { filename, contentType: input.contentType, size: data.length, data };
}

function teamPollShape(poll, staffId) {
  if (!poll) return null;
  return {
    question: poll.question, allowMultiple: !!poll.allowMultiple,
    options: (poll.options || []).map((option) => ({
      id: id(option._id), text: option.text,
      votes: (option.voters || []).length,
      votedByMe: (option.voters || []).some((voterId) => id(voterId) === id(staffId)),
    })),
    totalVotes: (poll.options || []).reduce((total, option) => total + (option.voters || []).length, 0),
  };
}

async function postTeamMessage(ctx, roomId, body) {
  if (!currentAgent(ctx) || !ctx.staff?.name) {
    throw E.forbidden('Link this account to an employee profile before posting in Team Room.');
  }
  const room = await getRoomForMember(ctx, roomId);
  const authorStaffId = currentAgent(ctx);
  const attachment = teamAttachmentFromBody(body.attachment);
  const pollBody = body.kind === 'poll' ? body.poll : null;
  if (attachment) {
    const usageRows = await TeamMessage.aggregate([
      { $match: { roomId: room._id } },
      { $unwind: '$attachments' },
      { $group: { _id: null, attachmentBytes: { $sum: { $ifNull: ['$attachments.size', 0] } } } },
    ]);
    const usedBytes = Number(usageRows[0]?.attachmentBytes || 0);
    const roomLimit = 3 * 1024 * 1024;
    if (usedBytes + attachment.size > roomLimit) {
      throw E.badRequest('This chat has reached its 3 MB total file-storage limit. The owner can clear this chat after confirming their password to free space for everyone.');
    }
  }
  if (!String(body.text || '').trim() && !attachment && !pollBody) {
    throw E.badRequest('Write a message, attach a file or create a poll before sending.');
  }
  if (body.kind === 'poll' && !pollBody) throw E.badRequest('Add a question and at least two poll options.');
  if (body.kind !== 'poll' && pollBody) throw E.badRequest('Poll details are only accepted for poll messages.');
  const recipientStaffIds = (room.members || []).filter((memberId) => id(memberId) !== id(authorStaffId));
  const message = await TeamMessage.create({
    roomId, authorStaffId, authorName: ctx.staff.name, kind: body.kind || 'message',
    text: String(body.text || '').trim(),
    attachments: attachment ? [attachment] : [],
    poll: pollBody ? {
      question: pollBody.question,
      options: pollBody.options.map((text) => ({ text, voters: [] })),
      allowMultiple: !!pollBody.allowMultiple,
      createdBy: authorStaffId,
    } : null,
    recipientStaffIds,
  });
  return { message: {
    id: id(message._id), roomId, authorStaffId: id(authorStaffId), authorName: message.authorName,
    authorAvatarUrl: ctx.staff.avatarUrl || '', kind: message.kind, text: message.text,
    attachments: (message.attachments || []).map((file) => ({
      id: id(file._id), filename: file.filename, contentType: file.contentType, size: file.size,
    })),
    poll: teamPollShape(message.poll, authorStaffId), reactions: [],
    createdAt: message.createdAt, updatedAt: message.updatedAt,
    recipientStaffIds: recipientStaffIds.map(id), receipts: [],
    editedAt: null, deletedForEveryone: false, sending: false,
  } };
}

async function getTeamMessageAttachment(ctx, messageId, attachmentId) {
  const message = await TeamMessage.findById(messageId).select('roomId attachments');
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  const file = (message.attachments || []).find((item) => id(item._id) === id(attachmentId));
  if (!file) throw E.notFound('Attachment not found.');
  return {
    attachment: {
      filename: file.filename, contentType: file.contentType, size: file.size,
      data: Buffer.from(file.data).toString('base64'),
    },
  };
}

async function toggleTeamMessageReaction(ctx, messageId, body) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  const staffId = currentAgent(ctx);
  if (!staffId) throw E.forbidden();
  const existing = (message.reactions || []).find((row) => id(row.staffId) === id(staffId));
  if (existing?.emoji === body.emoji) {
    message.reactions = message.reactions.filter((row) => id(row.staffId) !== id(staffId));
  } else {
    message.reactions = message.reactions.filter((row) => id(row.staffId) !== id(staffId));
    message.reactions.push({ staffId, emoji: body.emoji, createdAt: new Date() });
  }
  await message.save();
  return { reactions: (message.reactions || []).map((reaction) => ({
    staffId: id(reaction.staffId), emoji: reaction.emoji,
  })) };
}

async function voteTeamPoll(ctx, messageId, body) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  const staffId = currentAgent(ctx);
  if (!staffId || !message.poll) throw E.badRequest('This message does not contain an active poll.');
  const optionIds = [...new Set(body.optionIds.map(id))];
  if (!message.poll.allowMultiple && optionIds.length > 1) {
    throw E.badRequest('Choose one option for this poll.');
  }
  const validIds = new Set((message.poll.options || []).map((option) => id(option._id)));
  if (optionIds.some((optionId) => !validIds.has(optionId))) {
    throw E.badRequest('Choose a valid poll option.');
  }
  for (const option of message.poll.options) {
    option.voters = (option.voters || []).filter((voterId) => id(voterId) !== id(staffId));
    if (optionIds.includes(id(option._id))) option.voters.push(staffId);
  }
  await message.save();
  return { poll: teamPollShape(message.poll, staffId) };
}

async function getTeamMessageInfo(ctx, messageId) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  const room = await getRoomForMember(ctx, message.roomId);
  const authorStaffId = message.authorStaffId?._id || message.authorStaffId;
  if (id(authorStaffId) !== id(currentAgent(ctx))) {
    throw E.forbidden('Only the message sender can view its delivery and read information.');
  }
  const recipientIds = (message.recipientStaffIds?.length
    ? message.recipientStaffIds
    : (room.members || []).filter((memberId) => id(memberId) !== id(authorStaffId))).map(id);
  const [staffRows] = await Promise.all([
    Staff.find({ _id: { $in: recipientIds }, isDeleted: false }).select('_id name avatarUrl').lean(),
  ]);
  const receipts = message.receipts || [];
  const recipients = recipientIds.map((staffId) => {
    const staff = staffRows.find((row) => id(row._id) === staffId);
    const receipt = receipts.find((row) => id(row.staffId) === staffId);
    return {
      staffId, name: staff?.name || 'Team member', avatarUrl: staff?.avatarUrl || '',
      deliveredAt: receipt?.deliveredAt || null, readAt: receipt?.readAt || null,
    };
  });
  return {
    messageId: id(message._id), authorStaffId: id(authorStaffId),
    deliveredCount: recipients.filter((row) => row.deliveredAt).length,
    readCount: recipients.filter((row) => row.readAt).length,
    recipients,
  };
}

async function updateTeamMessage(ctx, messageId, body) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  if (id(message.authorStaffId?._id || message.authorStaffId) !== id(currentAgent(ctx))) {
    throw E.forbidden('You can edit only your own messages.');
  }
  if (message.deletedForEveryone) throw E.conflict('A deleted message cannot be edited.');
  message.text = body.text;
  message.editedAt = new Date();
  await message.save();
  await audit(ctx, {
    action: 'team_message.edited', module: 'teamRoom', recordId: message._id,
    newValue: { editedAt: message.editedAt },
  });
  return { message: { id: id(message._id), text: message.text, editedAt: message.editedAt, updatedAt: message.updatedAt } };
}

async function deleteTeamMessage(ctx, messageId, body) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  if (body.scope === 'everyone') {
    const isAuthor = id(message.authorStaffId?._id || message.authorStaffId) === id(currentAgent(ctx));
    if (!isAuthor && !canManageAllTeamRooms(ctx)) {
      throw E.forbidden('Only the sender or a Team Room administrator can delete this message for everyone.');
    }
    if (!message.deletedForEveryone) {
      message.deletedForEveryone = true;
      message.deletedAt = new Date();
      message.deletedBy = currentAgent(ctx);
      await message.save();
    }
  } else {
    await TeamMessage.updateOne({ _id: message._id }, { $addToSet: { hiddenFor: currentAgent(ctx) } });
  }
  await audit(ctx, {
    action: body.scope === 'everyone' ? 'team_message.deleted_for_everyone' : 'team_message.deleted_for_me',
    module: 'teamRoom', recordId: message._id, newValue: { scope: body.scope },
  });
  return { message: { id: id(message._id), scope: body.scope, deletedForEveryone: !!message.deletedForEveryone } };
}

async function clearTeamRoomMessages(ctx, roomId) {
  if (ctx.role?.isUnrestricted !== true) {
    throw E.forbidden('Only the account owner can permanently clear Team Room history.');
  }
  const room = await getRoomForMember(ctx, roomId);
  const usageRows = await TeamMessage.aggregate([
    { $match: { roomId: room._id } },
    { $unwind: '$attachments' },
    { $group: {
      _id: null,
      attachmentCount: { $sum: 1 },
      attachmentBytes: { $sum: { $ifNull: ['$attachments.size', 0] } },
    } },
  ]);
  const usage = usageRows[0] || {};
  const { result, historyClearedAt } = await withTx(async (session) => {
    const deleted = await TeamMessage.deleteMany({ roomId: room._id }, { session });
    const clearedAt = new Date();
    await TeamRoom.updateOne({ _id: room._id }, { $set: { historyClearedAt: clearedAt } }, { session });
    return { result: deleted, historyClearedAt: clearedAt };
  });
  const deletedMessages = Number(result.deletedCount || 0);
  const freedBytes = Number(usage.attachmentBytes || 0);
  await audit(ctx, {
    action: 'team_room.history_cleared',
    module: 'teamRoom',
    recordId: room._id,
    newValue: {
      deletedMessages,
      deletedAttachments: Number(usage.attachmentCount || 0),
      freedBytes,
      permanent: true,
    },
  });
  return {
    cleared: true,
    roomId: id(room._id),
    deletedMessages,
    deletedAttachments: Number(usage.attachmentCount || 0),
    freedBytes,
    storageLimitBytes: 3 * 1024 * 1024,
    historyClearedAt,
  };
}

async function pinTeamMessage(ctx, messageId, body) {
  const message = await TeamMessage.findById(messageId);
  if (!message) throw E.notFound('Message not found.');
  await getRoomForMember(ctx, message.roomId);
  message.pinned = body.pinned;
  message.pinnedBy = ctx.user._id;
  await message.save();
  await audit(ctx, { action: 'team_message.pin_changed', module: 'teamRoom', recordId: message._id, newValue: { pinned: body.pinned } });
  return { message: { id: message._id, pinned: message.pinned } };
}

module.exports = {
  listProductCatalog, listStock, listStockMovements, reconcileStock, updateMyStock, myOverview, requestStock, listStockRequests, reviewStockRequest,
  createSale, listSales, monthlyReport, listTransfers, listTransferRecipients, createTransfer, decideTransfer,
  createFranchise, listFranchises, createFranchiseSupply, listFranchiseSupplies, addFranchisePayment,
  listTeamRooms, listTeamContacts, createTeamDirectRoom, listTeamDirectory, createTeamRoom, addTeamRoomMembers, listTeamMessages, postTeamMessage,
  getTeamMessageInfo, getTeamMessageAttachment, toggleTeamMessageReaction, voteTeamPoll,
  updateTeamMessage, deleteTeamMessage, clearTeamRoomMessages, pinTeamMessage,
};
