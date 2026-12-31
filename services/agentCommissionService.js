const mongoose = require('mongoose');
const {
  AgentCommissionRule, AgentCommissionEntry, AgentCommissionSettlement, AgentProductProfitRule, Staff, nextNumber,
} = require('../database/models');
const { E } = require('../middleware/errors');
const { paging, pageMeta } = require('../middleware/pagination');
const { withTx } = require('./tx');
const { withIdempotency } = require('./idempotency');
const { audit } = require('./audit');
const { calculateCommission, periodForDate } = require('./agentCommissionRules');

const id = (value) => String(value || '');
const objectId = (value) => new mongoose.Types.ObjectId(String(value));
const canAll = (ctx, action) => (ctx.perms.can('agentCommissions', action) || []).some((scope) => scope.kind === 'all');

function resolveStaff(ctx, requested, action) {
  if (canAll(ctx, action)) return requested ? objectId(requested) : null;
  const own = ctx.staff && ctx.staff._id;
  if (!own) throw E.forbidden('This account is not linked to an employee profile.');
  if (requested && id(requested) !== id(own)) throw E.forbidden('You can access commission records only for your own employee account.');
  return own;
}

async function createForSaleCommission(sale, ctx, session) {
  const specific = await AgentCommissionRule.findOne({ staffId: sale.staffId, isActive: true }).sort({ updatedAt: -1 }).session(session).lean();
  const rule = specific || await AgentCommissionRule.findOne({ staffId: null, isActive: true }).sort({ updatedAt: -1 }).session(session).lean();
  if (!rule) return null;
  const calculated = calculateCommission(sale, rule);
  if (!calculated.amount) return null;
  const saleAt = sale.soldAt || new Date();
  const [entry] = await AgentCommissionEntry.create([{
    saleId: sale._id,
    saleNumber: sale.saleNumber,
    staffId: sale.staffId,
    ruleId: rule._id,
    ruleName: rule.name,
    basis: calculated.basis,
    baseAmount: calculated.baseAmount,
    ratePercent: rule.ratePercent,
    percentageAmount: calculated.percentageAmount,
    fixedAmount: calculated.fixedAmount,
    amount: calculated.amount,
    period: periodForDate(saleAt),
    saleAt,
    status: 'Pending',
  }], { session });
  return entry;
}

async function listRules(ctx) {
  const allAccess = canAll(ctx, 'view');
  const ownStaffId = ctx.staff && ctx.staff._id;
  const filter = allAccess ? {} : { $or: [{ staffId: ownStaffId || null }, { staffId: null }] };
  const rules = await AgentCommissionRule.find(filter).populate('staffId', 'name username').sort({ staffId: 1, updatedAt: -1 }).limit(500).lean();
  const staffAccess = ['create', 'edit', 'approve'].some((action) => canAll(ctx, action));
  const staff = staffAccess
    ? await Staff.find({ isDeleted: false, status: 'Active' }).select('name username').sort({ name: 1 }).limit(500).lean()
    : [];
  return {
    canManageAll: staffAccess,
    rules: rules.map((r) => ({
      id: r._id, name: r.name, staffId: r.staffId?._id || null,
      staffName: r.staffId?.name || 'All employees (default)',
      basis: r.basis, ratePercent: r.ratePercent, fixedPerSale: r.fixedPerSale,
      minSaleAmount: r.minSaleAmount, isActive: r.isActive, updatedAt: r.updatedAt,
    })),
    staff: staff.map((s) => ({ id: s._id, name: s.name, username: s.username || '' })),
  };
}

async function createRule(ctx, body) {
  if (!canAll(ctx, 'create')) throw E.forbidden('Commission rules can be configured only with all-employee access.');
  const staffId = body.staffId ? objectId(body.staffId) : null;
  if (staffId) {
    const staff = await Staff.findOne({ _id: staffId, isDeleted: false, status: 'Active' }).select('_id').lean();
    if (!staff) throw E.badRequest('Select an active employee.');
  }
  return withTx(async (session) => {
    if (body.isActive !== false) {
      await AgentCommissionRule.updateMany({ staffId, isActive: true }, { $set: { isActive: false, updatedBy: ctx.user._id } }, { session });
    }
    const [rule] = await AgentCommissionRule.create([{
      name: body.name, staffId, basis: body.basis, ratePercent: body.ratePercent,
      fixedPerSale: body.fixedPerSale, minSaleAmount: body.minSaleAmount,
      isActive: body.isActive !== false, createdBy: ctx.user._id, updatedBy: ctx.user._id,
    }], { session });
    await audit(ctx, { action: 'agent_commission.rule_created', module: 'agentCommissions', recordId: rule._id, newValue: { name: rule.name, staffId, basis: rule.basis, ratePercent: rule.ratePercent, fixedPerSale: rule.fixedPerSale, minSaleAmount: rule.minSaleAmount, isActive: rule.isActive } }, session);
    return { rule: { id: rule._id, name: rule.name, staffId, basis: rule.basis, ratePercent: rule.ratePercent, fixedPerSale: rule.fixedPerSale, minSaleAmount: rule.minSaleAmount, isActive: rule.isActive } };
  });
}

async function updateRule(ctx, ruleId, body) {
  if (!canAll(ctx, 'edit')) throw E.forbidden('Commission rules can be changed only with all-employee access.');
  return withTx(async (session) => {
    const rule = await AgentCommissionRule.findById(ruleId).session(session);
    if (!rule) throw E.notFound('Commission rule not found.');
    const oldValue = { name: rule.name, staffId: rule.staffId, basis: rule.basis, ratePercent: rule.ratePercent, fixedPerSale: rule.fixedPerSale, minSaleAmount: rule.minSaleAmount, isActive: rule.isActive };
    if (body.isActive === true) {
      await AgentCommissionRule.updateMany({ _id: { $ne: rule._id }, staffId: rule.staffId, isActive: true }, { $set: { isActive: false, updatedBy: ctx.user._id } }, { session });
    }
    for (const key of ['name', 'basis', 'ratePercent', 'fixedPerSale', 'minSaleAmount', 'isActive']) {
      if (body[key] !== undefined) rule[key] = body[key];
    }
    rule.updatedBy = ctx.user._id;
    await rule.save({ session });
    const newValue = { name: rule.name, staffId: rule.staffId, basis: rule.basis, ratePercent: rule.ratePercent, fixedPerSale: rule.fixedPerSale, minSaleAmount: rule.minSaleAmount, isActive: rule.isActive };
    await audit(ctx, { action: 'agent_commission.rule_updated', module: 'agentCommissions', recordId: rule._id, oldValue, newValue }, session);
    return { rule: { id: rule._id, ...newValue } };
  });
}


async function resolveProductProfit(stock, session) {
  const exactQuery = AgentProductProfitRule.findOne({
    storeId: 'main', ruleKey: 'item:' + id(stock.itemKey), isActive: true,
  });
  if (session) exactQuery.session(session);
  const exact = await exactQuery.lean();
  if (exact) return Number(exact.unitProfit);

  const defaultKey = stock.kind === 'testerbox' ? 'default:testerbox' :
    stock.kind === 'product' ? 'default:bottle' : null;
  if (!defaultKey) return null;
  const defaultQuery = AgentProductProfitRule.findOne({ storeId: 'main', ruleKey: defaultKey, isActive: true });
  if (session) defaultQuery.session(session);
  const fallback = await defaultQuery.lean();
  return fallback ? Number(fallback.unitProfit) : null;
}

async function listProductProfitRules(ctx) {
  if (!canAll(ctx, 'view')) throw E.forbidden('Product profit settings are visible only to administrators with all-employee access.');
  const rules = await AgentProductProfitRule.find({ storeId: 'main', isActive: true }).sort({ scope: 1, label: 1 }).limit(600).lean();
  const bottle = rules.find((r) => r.ruleKey === 'default:bottle');
  const tester = rules.find((r) => r.ruleKey === 'default:testerbox');
  return {
    defaultBottleProfit: bottle?.unitProfit ?? null,
    defaultTesterBoxProfit: tester?.unitProfit ?? null,
    overrides: rules.filter((r) => r.scope === 'item').map((r) => ({
      itemKey: r.itemKey, kind: r.kind, label: r.label, unitProfit: r.unitProfit,
    })),
  };
}

async function saveProductProfitRules(ctx, body) {
  if (!canAll(ctx, 'edit')) throw E.forbidden('Product profit settings require all-employee edit permission.');
  return withTx(async (session) => {
    const specs = [
      { ruleKey: 'default:bottle', scope: 'bottle_default', kind: 'product', label: 'All perfume bottles', unitProfit: body.defaultBottleProfit, itemKey: '' },
      { ruleKey: 'default:testerbox', scope: 'testerbox_default', kind: 'testerbox', label: 'All tester boxes', unitProfit: body.defaultTesterBoxProfit, itemKey: '' },
      ...body.overrides.map((row) => ({
        ruleKey: 'item:' + row.itemKey, scope: 'item', itemKey: row.itemKey,
        kind: row.kind, label: row.label, unitProfit: row.unitProfit,
      })),
    ];
    const activeKeys = specs.map((row) => row.ruleKey);
    await AgentProductProfitRule.updateMany(
      { storeId: 'main', isActive: true, ruleKey: { $nin: activeKeys } },
      { $set: { isActive: false, updatedBy: ctx.user._id } },
      { session },
    );
    for (const row of specs) {
      await AgentProductProfitRule.updateOne(
        { storeId: 'main', ruleKey: row.ruleKey },
        { $set: { ...row, isActive: true, updatedBy: ctx.user._id }, $setOnInsert: { createdBy: ctx.user._id } },
        { upsert: true, session },
      );
    }
    await audit(ctx, {
      action: 'agent_product_profit.rules_updated', module: 'agentCommissions',
      newValue: {
        defaultBottleProfit: body.defaultBottleProfit,
        defaultTesterBoxProfit: body.defaultTesterBoxProfit,
        overrides: body.overrides.map((row) => ({ itemKey: row.itemKey, label: row.label, unitProfit: row.unitProfit })),
      },
    }, session);
    return { saved: true, count: specs.length };
  });
}

function periodFilter(period) {
  return period ? { period } : {};
}

async function listLedger(ctx, query) {
  const staffId = resolveStaff(ctx, query.staffId, 'view');
  const filter = { ...periodFilter(query.period) };
  if (staffId) filter.staffId = staffId;
  if (query.status) filter.status = query.status;
  const { page, limit, skip } = paging(query);
  const [rows, total, totals] = await Promise.all([
    AgentCommissionEntry.find(filter).populate('staffId', 'name username').sort({ saleAt: -1, createdAt: -1 }).skip(skip).limit(limit).lean(),
    AgentCommissionEntry.countDocuments(filter),
    AgentCommissionEntry.aggregate([{ $match: filter }, { $group: { _id: '$status', amount: { $sum: '$amount' }, count: { $sum: 1 } } }]),
  ]);
  return {
    entries: rows.map((r) => ({
      id: r._id, saleNumber: r.saleNumber, staffId: r.staffId?._id || r.staffId,
      staffName: r.staffId?.name || '', period: r.period, saleAt: r.saleAt,
      ruleName: r.ruleName, basis: r.basis, baseAmount: r.baseAmount,
      ratePercent: r.ratePercent, percentageAmount: r.percentageAmount,
      fixedAmount: r.fixedAmount, amount: r.amount, status: r.status,
      settlementId: r.settlementId || null,
    })),
    totals: Object.fromEntries(totals.map((t) => [t._id, { amount: t.amount, count: t.count }])),
    pagination: pageMeta(total, page, limit),
  };
}

async function listSettlements(ctx, query) {
  const staffId = resolveStaff(ctx, query.staffId, 'view');
  const filter = { ...periodFilter(query.period) };
  if (staffId) filter.staffId = staffId;
  const { page, limit, skip } = paging(query);
  const [rows, total] = await Promise.all([
    AgentCommissionSettlement.find(filter).populate('staffId', 'name username').sort({ settledAt: -1 }).skip(skip).limit(limit).lean(),
    AgentCommissionSettlement.countDocuments(filter),
  ]);
  return {
    settlements: rows.map((r) => ({
      id: r._id, settlementNumber: r.settlementNumber, staffId: r.staffId?._id || r.staffId,
      staffName: r.staffId?.name || '', period: r.period, entryCount: r.entryCount,
      amount: r.amount, method: r.method, reference: r.reference || '',
      note: r.note || '', settledAt: r.settledAt,
    })),
    pagination: pageMeta(total, page, limit),
  };
}

async function settle(ctx, body, requestKey) {
  if (!canAll(ctx, 'approve')) throw E.forbidden('Payouts require all-employee settlement permission.');
  const staffId = resolveStaff(ctx, body.staffId, 'approve');
  if (!staffId) throw E.badRequest('Select an employee before settling commissions.');
  return withIdempotency({ scope: 'agent-commission:settle', key: requestKey, actorId: ctx.user._id, storeId: ctx.user.storeId || 'main', payload: { staffId, body } }, async (session) => {
    const filter = { staffId, period: body.period, status: 'Pending' };
    if (body.entryIds?.length) filter._id = { $in: body.entryIds.map(objectId) };
    const entries = await AgentCommissionEntry.find(filter).sort({ saleAt: 1 }).session(session).lean();
    if (!entries.length) throw E.conflict('There are no pending commission entries for this employee and period.');
    if (body.entryIds?.length && entries.length !== body.entryIds.length) {
      throw E.conflict('Some selected commissions are already settled or do not belong to this employee and period. Refresh the ledger.');
    }
    const amount = entries.reduce((sum, row) => sum + row.amount, 0);
    const settlementNumber = await nextNumber('agent-commission-settlement', 'ACP', 6);
    const [settlement] = await AgentCommissionSettlement.create([{
      settlementNumber, staffId, period: body.period,
      entryIds: entries.map((row) => row._id), entryCount: entries.length, amount,
      method: body.method, reference: body.reference, note: body.note,
      settledBy: ctx.user._id, settledAt: new Date(),
    }], { session });
    const changed = await AgentCommissionEntry.updateMany(
      { _id: { $in: entries.map((row) => row._id) }, status: 'Pending' },
      { $set: { status: 'Settled', settlementId: settlement._id } },
      { session },
    );
    if ((changed.modifiedCount ?? changed.nModified) !== entries.length) {
      throw E.conflict('Commission entries changed while settling. No payout was recorded; refresh and try again.');
    }
    await audit(ctx, { action: 'agent_commission.settled', module: 'agentCommissions', recordId: settlement._id, newValue: { settlementNumber, staffId, period: body.period, entryCount: entries.length, amount, method: body.method, reference: body.reference } }, session);
    return { settlement: { id: settlement._id, settlementNumber, staffId, period: body.period, entryCount: entries.length, amount, method: body.method, settledAt: settlement.settledAt } };
  });
}

module.exports = { createForSaleCommission, listRules, createRule, updateRule, resolveProductProfit, listProductProfitRules, saveProductProfitRules, listLedger, listSettlements, settle };
