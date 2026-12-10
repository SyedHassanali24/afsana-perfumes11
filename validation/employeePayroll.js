const { z } = require('./common');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid employee ID.');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month such as 2026-12.');

const salaryRuleBody = z.object({
  staffId: objectId,
  effectiveMonth: period,
  monthlySalary: z.number().min(0).max(100000000),
  monthlyAllowance: z.number().min(0).max(100000000).default(0),
  note: z.string().trim().max(500).optional(),
});

const runBody = z.object({
  note: z.string().trim().max(500).optional(),
});

const adjustmentBody = z.object({
  additions: z.number().min(0).max(100000000).optional(),
  deductions: z.number().min(0).max(100000000).optional(),
  note: z.string().trim().max(500).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one adjustment.');

const paymentBody = z.object({
  staffId: objectId,
  amount: z.number().min(0.01).max(100000000),
  method: z.enum(['Cash', 'Bank Transfer', 'Other']).default('Bank Transfer'),
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
});

const paymentsQuery = z.object({ period: period.optional() });

module.exports = { salaryRuleBody, runBody, adjustmentBody, paymentBody, paymentsQuery };
