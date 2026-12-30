const { z } = require('./common');

const influencerRequestBody = z.object({
  influencerName: z.string().trim().min(2).max(120),
  code: z.string().trim().min(3).max(30).regex(/^[A-Za-z0-9_-]+$/, 'Use 3–30 letters, numbers, hyphens or underscores.'),
  platform: z.enum(['instagram', 'tiktok', 'youtube', 'facebook', 'other']).default('instagram'),
  handle: z.string().trim().max(120).optional(),
  profileUrl: z.string().trim().url().max(500),
  discountType: z.enum(['none', 'percentage', 'fixed', 'free_shipping']).default('percentage'),
  discountValue: z.number().min(0).max(10000000).default(10),
  commissionType: z.enum(['percentage', 'fixed']).default('percentage'),
  commissionValue: z.number().min(0).max(10000000).default(10),
  note: z.string().trim().max(500).optional(),
}).superRefine((value, ctx) => {
  if (value.discountType === 'percentage' && (value.discountValue <= 0 || value.discountValue > 100)) {
    ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Discount percentage must be between 1 and 100.' });
  }
  if (value.commissionType === 'percentage' && value.commissionValue > 100) {
    ctx.addIssue({ code: 'custom', path: ['commissionValue'], message: 'Commission percentage cannot exceed 100.' });
  }
});

const influencerRequestReviewBody = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500).optional(),
});

module.exports = { influencerRequestBody, influencerRequestReviewBody };
