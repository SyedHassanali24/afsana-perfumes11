const { z } = require('./common');
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid record ID');
const positiveQty = z.number().int().min(1).max(10000);
const phone = z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid mobile number');
const itemKey = z.string().trim().min(1).max(100);
const agentLine = z.object({
  kind: z.enum(['product', 'bag', 'box', 'accessory', 'testerbox', 'other']),
  variantId: objectId.optional(),
  name: z.string().trim().max(160).optional(),
  quantity: positiveQty,
}).superRefine((line, ctx) => {
  if (line.kind === 'product' && !line.variantId) ctx.addIssue({ code: 'custom', path: ['variantId'], message: 'Choose a product size.' });
  if (line.kind !== 'product' && !line.name) ctx.addIssue({ code: 'custom', path: ['name'], message: 'Enter the packaging item name.' });
});
const stockRequestBody = z.object({
  lines: z.array(agentLine).min(1).max(30),
  requestNote: z.string().trim().max(500).optional(),
});
const stockSelfUpdateBody = z.object({
  itemKey,
  countedQuantity: z.number().int().min(0).max(1000000),
  note: z.string().trim().max(500).optional(),
});
const stockReconcileBody = z.object({
  staffId: objectId.optional(),
  itemKey,
  countedQuantity: z.number().int().min(0).max(1000000),
  note: z.string().trim().min(3).max(500),
  confirmPassword: z.string().min(1).max(128),
});
const stockReviewBody = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(500).optional(),
  costs: z.array(z.object({ itemKey, unitCost: z.number().min(0).max(10000000) })).max(30).optional(),
});
const saleBody = z.object({
  customer: z.object({
    name: z.string().trim().min(2).max(100),
    phone: phone.optional(),
    email: z.preprocess((v) => v === '' ? undefined : v, z.string().trim().email().max(254).optional()),
  }),
  saleType: z.enum(['product', 'deal']).default('product'),
  dealName: z.string().trim().max(120).optional(),
  lines: z.array(z.object({ itemKey, quantity: positiveQty, unitPrice: z.number().min(0).max(10000000) })).min(1).max(30),
  amountReceived: z.number().min(0).max(100000000).optional(),
  note: z.string().trim().max(500).optional(),
  soldAt: z.coerce.date().optional(),
}).superRefine((value, ctx) => {
  if (value.saleType === 'deal' && !String(value.dealName || '').trim()) {
    ctx.addIssue({ code: 'custom', path: ['dealName'], message: 'Enter the name of the deal.' });
  }
});
const transferBody = z.object({
  toStaffId: objectId,
  lines: z.array(z.object({ itemKey, quantity: positiveQty })).min(1).max(30),
  note: z.string().trim().max(500).optional(),
});
const transferDecisionBody = z.object({
  decision: z.enum(['accept', 'reject']),
  note: z.string().trim().max(500).optional(),
});
const franchiseBody = z.object({
  agentStaffId: objectId.optional(),
  name: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(100),
  phone,
  email: z.preprocess((v) => v === '' ? undefined : v, z.string().trim().email().max(254).optional()),
  address: z.string().trim().max(250).optional(),
  city: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(1000).optional(),
});
const franchiseSupplyBody = z.object({
  franchiseId: objectId,
  lines: z.array(z.object({ itemKey, quantity: positiveQty, unitPrice: z.number().min(0).max(10000000) })).min(1).max(30),
  paidAmount: z.number().min(0).max(100000000).optional(),
  note: z.string().trim().max(500).optional(),
  suppliedAt: z.coerce.date().optional(),
});
const paymentBody = z.object({
  amount: z.number().positive().max(100000000),
  method: z.enum(['Cash', 'Bank Transfer', 'Other']).default('Cash'),
  reference: z.string().trim().max(100).optional(),
});
const teamRoomBody = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
  members: z.array(objectId).max(200).optional(),
});
const teamRoomMembersBody = z.object({
  members: z.array(objectId).min(1).max(200),
});
const teamRoomClearBody = z.object({
  confirmPassword: z.string().min(1).max(200),
});
const teamDirectBody = z.object({
  staffId: objectId,
});
const teamAttachmentBody = z.object({
  filename: z.string().trim().min(1).max(160),
  contentType: z.string().trim().min(3).max(120),
  data: z.string().min(100).max(5400000),
});
const teamPollBody = z.object({
  question: z.string().trim().min(3).max(240),
  options: z.array(z.string().trim().min(1).max(100)).min(2).max(8),
  allowMultiple: z.boolean().default(false),
});
const teamMessageBody = z.object({
  text: z.string().trim().max(3000).optional().default(''),
  kind: z.enum(['message', 'note', 'announcement', 'attachment', 'audio', 'poll']).default('message'),
  attachment: teamAttachmentBody.optional(),
  poll: teamPollBody.optional(),
});
const teamMessageUpdateBody = z.object({
  text: z.string().trim().min(1).max(3000),
});
const teamMessageDeleteBody = z.object({
  scope: z.enum(['me', 'everyone']),
});
const teamReactionBody = z.object({ emoji: z.enum(['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '👏']) });
const teamPollVoteBody = z.object({ optionIds: z.array(objectId).max(8) });
const pinBody = z.object({ pinned: z.boolean() });
const query = z.object({
  q: z.string().trim().max(100).optional(),
  staffId: objectId.optional(),
  franchiseId: objectId.optional(),
  status: z.string().trim().max(30).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const teamMessagesQuery = query.extend({
  after: z.coerce.date().optional(),
  read: z.preprocess((value) => value === true || value === 'true', z.boolean()).default(false),
});
module.exports = {
  stockRequestBody, stockReviewBody, stockReconcileBody, stockSelfUpdateBody, saleBody, transferBody, transferDecisionBody,
  franchiseBody, franchiseSupplyBody, paymentBody, teamRoomBody, teamRoomMembersBody, teamRoomClearBody, teamDirectBody, teamMessageBody,
  teamMessagesQuery, teamMessageUpdateBody, teamMessageDeleteBody, teamAttachmentBody, teamPollBody, teamReactionBody, teamPollVoteBody, pinBody, query,
};
