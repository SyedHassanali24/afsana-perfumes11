const { z } = require('./common');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid record ID');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a valid period such as 2026-12.');

const ruleBody = z.object({
  name: z.string().trim().min(2).max(100),
  staffId: objectId.optional(),
  basis: z.enum(['revenue', 'profit']),
  ratePercent: z.number().min(0).max(100),
  fixedPerSale: z.number().min(0).max(10000000).default(0),
  minSaleAmount: z.number().min(0).max(100000000).default(0),
  isActive: z.boolean().default(true),
}).superRefine((value, ctx) => {
  if (value.ratePercent <= 0 && value.fixedPerSale <= 0) {
    ctx.addIssue({ code: 'custom', path: ['ratePercent'], message: 'Set a percentage or a fixed incentive.' });
  }
});

const rulePatch = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  basis: z.enum(['revenue', 'profit']).optional(),
  ratePercent: z.number().min(0).max(100).optional(),
  fixedPerSale: z.number().min(0).max(10000000).optional(),
  minSaleAmount: z.number().min(0).max(100000000).optional(),
  isActive: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'Change at least one rule field.');


const productProfitRulesBody = z.object({
  defaultBottleProfit: z.number().min(0).max(10000000),
  defaultTesterBoxProfit: z.number().min(0).max(10000000),
  overrides: z.array(z.object({
    itemKey: z.string().trim().min(1).max(100),
    kind: z.enum(['product', 'testerbox', 'other', 'bag', 'box', 'accessory']),
    label: z.string().trim().min(1).max(160),
    unitProfit: z.number().min(0).max(10000000),
  })).max(500).default([]),
}).superRefine((value, ctx) => {
  const keys = value.overrides.map((row) => row.itemKey);
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: 'custom', path: ['overrides'], message: 'Each item can have only one profit override.' });
});

const listQuery = z.object({
  staffId: objectId.optional(),
  period: period.optional(),
  status: z.enum(['Pending', 'Settled', 'Voided']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const settlementBody = z.object({
  staffId: objectId.optional(),
  period,
  entryIds: z.array(objectId).min(1).max(500).optional(),
  method: z.enum(['Cash', 'Bank Transfer', 'Other']).default('Cash'),
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.entryIds && new Set(value.entryIds).size !== value.entryIds.length) {
    ctx.addIssue({ code: 'custom', path: ['entryIds'], message: 'A commission entry can only be selected once.' });
  }
});

module.exports = { ruleBody, rulePatch, listQuery, settlementBody, productProfitRulesBody };
