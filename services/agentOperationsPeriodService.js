const {
  AgentOperationsPeriod, AgentSale, FranchiseSupply, AgentCommissionEntry,
} = require('../database/models');
const { E } = require('../middleware/errors');
const { withTx } = require('./tx');
const { audit } = require('./audit');
const { periodForDate, periodRange } = require('./agentCommissionRules');

const canAll = (ctx, action) => (ctx.perms.can('businessPeriods', action) || []).some((scope) => scope.kind === 'all');

async function assertPeriodOpen(period, session) {
  const record = await AgentOperationsPeriod.findOne({ period }).session(session).lean();
  if (record?.status === 'Closed') {
    throw E.conflict(`Agent operations period ${period} is closed. Backdated entries are not allowed.`);
  }
  if (record) {
    const changed = await AgentOperationsPeriod.updateOne(
      { _id: record._id, status: 'Open' },
      { $inc: { activityVersion: 1 } },
      { session },
    );
    if ((changed.modifiedCount ?? changed.nModified) !== 1) {
      throw E.conflict(`Agent operations period ${period} is being closed. Refresh and try again.`);
    }
    return;
  }
  try {
    await AgentOperationsPeriod.create([{ period, status: 'Open', activityVersion: 1 }], { session });
  } catch (error) {
    if (error && error.code === 11000) {
      throw E.conflict(`Agent operations period ${period} changed while this entry was being saved. Refresh and try again.`);
    }
    throw error;
  }
}

async function listClosedPeriods(ctx) {
  if (!canAll(ctx, 'view')) throw E.forbidden('Monthly period-close history requires all-business view access.');
  const rows = await AgentOperationsPeriod.find({ status: 'Closed' })
    .populate('closedBy', 'name')
    .sort({ period: -1 })
    .limit(36)
    .lean();
  return {
    canCloseAll: canAll(ctx, 'approve'),
    periods: rows.map((row) => ({
      id: row._id,
      period: row.period,
      status: row.status,
      closedAt: row.closedAt,
      closedBy: row.closedBy?.name || '',
      note: row.note || '',
      snapshot: {
        directSalesCount: row.snapshot?.directSalesCount || 0,
        directSalesRevenue: row.snapshot?.directSalesRevenue || 0,
        franchiseSupplyCount: row.snapshot?.franchiseSupplyCount || 0,
        franchiseSupplyRevenue: row.snapshot?.franchiseSupplyRevenue || 0,
        commissionEntryCount: row.snapshot?.commissionEntryCount || 0,
        settledCommissionCount: row.snapshot?.settledCommissionCount || 0,
        settledCommissionAmount: row.snapshot?.settledCommissionAmount || 0,
        totalRevenue: row.snapshot?.totalRevenue || 0,
      },
    })),
  };
}

async function closePeriod(ctx, period, body) {
  if (!canAll(ctx, 'approve')) throw E.forbidden('Closing a business period requires all-business approval access.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period || ''))) {
    throw E.badRequest('Select a valid month in YYYY-MM format.');
  }
  const currentPeriod = periodForDate(new Date());
  if (period >= currentPeriod) {
    throw E.badRequest('Only a completed previous month can be closed.');
  }
  const range = periodRange(period);
  return withTx(async (session) => {
    const existing = await AgentOperationsPeriod.findOne({ period }).session(session);
    if (existing?.status === 'Closed') throw E.conflict(`The ${period} period is already closed.`);

    const commissionRows = await AgentCommissionEntry.aggregate([
      { $match: { period } },
      { $group: {
        _id: '$status',
        count: { $sum: 1 },
        amount: { $sum: '$amount' },
      } },
    ]).session(session);
    const pending = commissionRows.find((row) => row._id === 'Pending');
    if (pending?.count) {
      throw E.conflict(`Settle ${pending.count} pending commission entries (${Math.round(pending.amount || 0).toLocaleString('en-PK')} PKR) before closing ${period}.`);
    }

    const [salesRows, supplyRows] = await Promise.all([
      AgentSale.aggregate([
        { $match: { soldAt: { $gte: range.from, $lt: range.to } } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$revenue' } } },
      ]).session(session),
      FranchiseSupply.aggregate([
        { $match: { suppliedAt: { $gte: range.from, $lt: range.to } } },
        { $group: { _id: null, count: { $sum: 1 }, revenue: { $sum: '$revenue' } } },
      ]).session(session),
    ]);
    const sales = salesRows[0] || { count: 0, revenue: 0 };
    const supplies = supplyRows[0] || { count: 0, revenue: 0 };
    const commissionCount = commissionRows.reduce((sum, row) => sum + row.count, 0);
    const settledCommissions = commissionRows.find((row) => row._id === 'Settled') || { count: 0, amount: 0 };
    const snapshot = {
      directSalesCount: sales.count || 0,
      directSalesRevenue: sales.revenue || 0,
      franchiseSupplyCount: supplies.count || 0,
      franchiseSupplyRevenue: supplies.revenue || 0,
      commissionEntryCount: commissionCount,
      settledCommissionCount: settledCommissions.count || 0,
      settledCommissionAmount: settledCommissions.amount || 0,
      totalRevenue: (sales.revenue || 0) + (supplies.revenue || 0),
    };
    const closedAt = new Date();
    let record;
    if (existing) {
      existing.status = 'Closed';
      existing.snapshot = snapshot;
      existing.note = body.note || '';
      existing.closedBy = ctx.user._id;
      existing.closedAt = closedAt;
      existing.activityVersion += 1;
      record = await existing.save({ session });
    } else {
      [record] = await AgentOperationsPeriod.create([{
        period, status: 'Closed', activityVersion: 1, snapshot,
        note: body.note || '', closedBy: ctx.user._id, closedAt,
      }], { session });
    }
    await audit(ctx, {
      action: 'agent_operations.period_closed',
      module: 'businessPeriods',
      recordId: record._id,
      newValue: { period, snapshot, note: body.note || '' },
    }, session);
    return { period: record.period, status: record.status, closedAt: record.closedAt, snapshot };
  });
}

module.exports = { assertPeriodOpen, listClosedPeriods, closePeriod };
