const { z, objectId, num, bool, paging, confirmPassword } = require('./common');
const C = require('../database/constants');
const { isAllowedImageUrl } = require('../services/mediaRules');
// picture address: normal https link OR one of our own uploads (/api/media/<id>)
const imageAddress = z.string().trim().max(500).refine(isAllowedImageUrl, 'Enter a valid picture address');
const uploadBody = z.object({ filename: z.string().trim().max(120).optional(), contentType: z.string().max(40), data: z.string().min(100).max(980000) });
const videoUploadStartBody = z.object({ filename: z.string().trim().min(1).max(120), contentType: z.enum(['video/mp4', 'video/webm']), size: z.number().int().min(1).max(250 * 1024 * 1024) });
const videoUploadChunkBody = z.object({ data: z.string().min(4).max(5592408) });
const { normalizePhone } = require('../services/phone');

// ---------- auth ----------
const loginBody = z.object({ email: z.string().trim().min(3).max(254), password: z.string().min(1).max(200), deviceId: z.string().min(20).max(128).optional(), turnstileToken: z.string().max(2048).optional() });

// ---------- products ----------
const variantBase = {
  sku: z.string().trim().min(1).max(60),
  label: z.string().trim().max(30).optional(),
  sizeMl: z.number().int().positive(),
  price: z.number().min(0),
  salePrice: z.number().min(0).optional(),
  costPrice: z.number().min(0).optional(),
  barcode: z.string().max(60).optional(),
  weightGrams: z.number().min(0).optional(),
};
const variantCreate = z.object({ ...variantBase, stock: z.number().int().min(0).default(0) });
const variantPatch = z.object({
  label: variantBase.label, barcode: variantBase.barcode, weightGrams: variantBase.weightGrams,
  price: variantBase.price.optional(), salePrice: variantBase.salePrice, costPrice: variantBase.costPrice,
  isActive: z.boolean().optional(), confirmPassword,
});

const productBase = {
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/).max(160).optional(),
  sku: z.string().trim().min(1).max(60),
  barcode: z.string().max(60).optional(),
  brandId: objectId.optional(),
  categoryId: objectId,
  collectionIds: z.array(objectId).max(20).optional(),
  productType: z.enum(['single', 'bundle', 'giftbox', 'tester']).optional(),
  status: z.enum(C.PRODUCT_STATUSES).optional(),
  fragrance: z.object({
    familyId: objectId.optional(), scentType: z.string().max(60).optional(),
    gender: z.enum(['Men', 'Women', 'Unisex']).optional(), concentration: z.string().max(40).optional(),
    longevity: z.string().max(40).optional(), projection: z.string().max(40).optional(),
    seasons: z.array(z.string().max(30)).max(8).optional(), occasions: z.array(z.string().max(30)).max(12).optional(),
  }).optional(),
  notes: z.object({ top: z.array(z.string().max(40)).max(15).optional(), heart: z.array(z.string().max(40)).max(15).optional(), base: z.array(z.string().max(40)).max(15).optional() }).optional(),
  profile: z.object({ freshness: z.number().min(0).max(100).optional(), sweetness: z.number().min(0).max(100).optional(), woody: z.number().min(0).max(100).optional(), spicy: z.number().min(0).max(100).optional(), floral: z.number().min(0).max(100).optional() }).optional(),
  media: z.array(z.object({ kind: z.string().max(20).optional(), url: imageAddress, alt: z.string().max(200).optional(), sortOrder: z.number().optional() })).max(30).optional(),
  content: z.object({ shortDescription: z.string().max(500).optional(), fullDescription: z.string().max(10000).optional() }).optional(),
  seo: z.object({ title: z.string().max(120).optional(), metaDescription: z.string().max(300).optional(), keywords: z.array(z.string().max(40)).max(20).optional(), canonicalUrl: z.string().url().optional(), ogImage: z.string().url().optional() }).optional(),
  tags: z.array(z.string().max(40)).max(20).optional(),
};
const productCreate = z.object({ ...productBase, variants: z.array(variantCreate).min(1).max(12) });
const productPatch = z.object(productBase).partial();

const publicProductsQuery = z.object({
  q: z.string().trim().max(80).optional(), category: z.string().max(100).optional(), collection: z.string().max(100).optional(), brand: z.string().max(100).optional(),
  gender: z.enum(['Men', 'Women', 'Unisex']).optional(),
  minPrice: num(z.number().min(0).optional()), maxPrice: num(z.number().min(0).optional()),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'popular']).optional(), ...paging,
});
const adminProductsQuery = z.object({
  q: z.string().trim().max(80).optional(), category: objectId.optional(), status: z.enum(C.PRODUCT_STATUSES).optional(), ...paging,
});

// ---------- inventory ----------
const adjustBody = z.object({
  variantId: objectId,
  type: z.enum(['restock', 'damaged', 'adjustment']),
  quantity: z.number().int(),
  reason: z.string().trim().min(3).max(300),
  confirmPassword,
}).superRefine((v, ctx) => {
  if (v.quantity === 0) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Quantity cannot be 0' });
  if (v.type !== 'adjustment' && v.quantity < 0) ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Quantity must be positive' });
});
const inventoryQuery = z.object({ q: z.string().trim().max(80).optional(), low: bool, productId: objectId.optional(), ...paging });
const historyQuery = z.object({ variantId: objectId.optional(), type: z.enum(C.STOCK_TX_TYPES).optional(), ...paging });

// ---------- orders ----------
const phone = z.string().trim().regex(/^[0-9+\-\s]{10,15}$/, 'Enter a valid phone number').transform(normalizePhone);
const checkoutBody = z.object({
  items: z.array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(20) })).min(1).max(30),
  customer: z.object({ name: z.string().trim().min(2).max(100), phone, email: z.string().email().max(200) }),
  shippingAddress: z.object({ fullName: z.string().trim().max(100).optional(), line1: z.string().trim().min(5).max(200), line2: z.string().max(200).optional(), city: z.string().trim().min(2).max(80), postalCode: z.string().max(12).optional(), phone: phone.optional() }),
  paymentMethod: z.enum(C.PAYMENT_METHODS),
  emailMarketingOptIn: z.boolean().optional().default(false),
  whatsappMarketingOptIn: z.boolean().optional().default(false),
  whatsappOrderUpdatesOptIn: z.boolean().optional().default(false),
  couponCode: z.string().trim().max(40).optional(),
  referralCode: z.string().trim().max(30).optional(),
});
const conciergeBody = z.object({
  message: z.string().trim().min(1).max(1200),
  history: z.array(z.object({
    role: z.enum(['user', 'model']),
    text: z.string().trim().min(1).max(1200),
  })).max(8).optional().default([]),
});
const trackQuery = z.object({ phone });
const ordersQuery = z.object({
  q: z.string().trim().max(80).optional(), status: z.enum(C.ORDER_STATUSES).optional(),
  paymentStatus: z.enum(C.PAYMENT_STATUSES).optional(), ...paging,
});
const statusBody = z.object({ status: z.enum(C.ORDER_STATUSES), note: z.string().trim().max(300).optional() });
const noteBody = z.object({ text: z.string().trim().min(1).max(500) });
const paymentBody = z.object({ paymentStatus: z.enum(['Pending', 'Paid', 'Failed']), reference: z.string().max(100).optional() });

// ---------- passwords ----------
const passwordRule = (min) => z.string().min(min, `Use at least ${min} characters`).max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use both letters and numbers');
const changePasswordBody = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordRule(10) });

// ---------- staff / roles ----------
const deniedFields = z.array(z.enum(C.RESTRICTABLE_FIELDS)).max(C.RESTRICTABLE_FIELDS.length);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');
const workingHours = z.object({
  enabled: z.boolean(), days: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  start: hhmm.optional(), end: hhmm.optional(), timezone: z.string().max(60).optional(),
}).refine((w) => !w.enabled || (w.start && w.end && w.days && w.days.length), 'Choose days, start and end time');
const staffQuery = z.object({ q: z.string().trim().max(80).optional(), status: z.enum(['Active', 'Suspended', 'Disabled']).optional(), roleId: objectId.optional(), ...paging });
const staffUsername = z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,30}$/, 'Use 3–30 letters, numbers, dots, underscores or hyphens');
const scopeIn = z.object({ kind: z.enum(C.SCOPES).default('all'), values: z.array(z.string().max(80)).max(200).default([]) });
const grantIn = z.object({ module: z.enum(C.MODULES), actions: z.array(z.enum(C.ACTIONS)).min(1).max(C.ACTIONS.length), scope: scopeIn.optional() });
const staffCreate = z.object({
  name: z.string().trim().min(2).max(100), username: staffUsername.optional(), email: z.preprocess((v) => v === '' ? undefined : v, z.string().trim().email().max(200).optional()), roleId: objectId,
  password: passwordRule(10).optional(), workingHours: workingHours.optional(), deniedFields: deniedFields.optional(), permissionGrants: z.array(grantIn).max(C.MODULES.length * 2).optional(),
});
const staffProfile = z.object({ avatarUrl: imageAddress.optional(), phone: z.string().trim().max(30).optional(), jobTitle: z.string().trim().max(100).optional(), department: z.string().trim().max(100).optional(), bio: z.string().trim().max(1000).optional(), address: z.string().trim().max(250).optional(), city: z.string().trim().max(80).optional(), country: z.string().trim().max(80).optional() });
const staffPatch = z.object({
  name: z.string().trim().min(2).max(100), username: staffUsername.optional(), roleId: objectId, status: z.enum(['Active', 'Suspended', 'Disabled']),
  workingHours, deniedFields, permissionGrants: z.array(grantIn).max(C.MODULES.length * 2),
}).partial();
const staffPasswordBody = z.object({ password: passwordRule(10).optional() });
const overrideBody = z.object({
  effect: z.enum(['allow', 'deny']), module: z.enum(C.MODULES), actions: z.array(z.enum(C.ACTIONS)).min(1).max(C.ACTIONS.length),
  scope: scopeIn.optional(), startsAt: z.coerce.date().optional(), expiresAt: z.coerce.date().optional(), reason: z.string().trim().min(3).max(300),
});
const roleCreate = z.object({
  name: z.string().trim().min(2).max(60), description: z.string().trim().max(300).optional(),
  level: z.number().int().min(1).max(99), grants: z.array(grantIn).max(C.MODULES.length * 2), deniedFields: deniedFields.optional(),
});
const roleUpdate = roleCreate.partial();
const historyQuery2 = z.object({ staffId: objectId.optional(), roleId: objectId.optional(), ...paging });
const auditQuery = z.object({
  q: z.string().trim().max(60).optional(), module: z.enum(C.MODULES).optional(), userId: objectId.optional(),
  from: z.coerce.date().optional(), to: z.coerce.date().optional(), ...paging,
});

// ---------- customer accounts ----------
const custPhone = z.string().trim().regex(/^[0-9+\-\s()]{10,18}$/, 'Enter a valid phone number').transform(normalizePhone);
const registerBody = z.object({
  name: z.string().trim().min(2).max(100), phone: custPhone,
  email: z.string().trim().email().max(200),
  password: passwordRule(8),
});
const customerLoginBody = z.object({ identifier: z.string().trim().min(3).max(200), password: z.string().min(1).max(200) });
const profilePatch = z.object({ name: z.string().trim().min(2).max(100), city: z.string().trim().max(80), email: z.string().trim().email().max(200).optional() }).partial();
const customerChangePassword = z.object({ currentPassword: z.string().min(1).max(200), newPassword: passwordRule(8) });
const forgotBody = z.object({ email: z.string().trim().email().max(200) });
const verifyForgotBody = z.object({ email: z.string().trim().email().max(200), otp: z.string().regex(/^\d{6}$/, 'Enter the six-digit code from your email') });
const resetBody = z.object({ resetToken: z.string().regex(/^[a-f\d]{64}$/i, 'Verify your email first'), newPassword: passwordRule(8) });
const offerLeadBody = z.object({
  email: z.string().trim().email().max(200),
  phone: custPhone,
  marketingConsent: z.literal(true),
  source: z.string().trim().max(80).optional(),
});
const offerLeadQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['New', 'Contacted', 'Converted', 'Unsubscribed']).optional(),
  ...paging,
});

// ---------- storefront: cart, wishlist, addresses, my orders ----------
const cartItems = z.array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(20) })).max(30);
const quoteBody = z.object({ items: cartItems, couponCode: z.string().trim().max(40).optional(), referralCode: z.string().trim().max(30).optional(), city: z.string().trim().max(80).optional() });
const cartBody = z.object({ items: cartItems, couponCode: z.string().trim().max(40).optional().or(z.literal('')).transform((v) => v || undefined) });
const cartMergeBody = z.object({ items: cartItems, couponCode: z.string().trim().max(40).optional().or(z.literal('')).transform((v) => v || undefined), mergeKey: z.string().trim().min(12).max(128).regex(/^[A-Za-z0-9._:-]+$/) });
const addressBody = z.object({
  type: z.enum(['Home', 'Office', 'Other']).default('Home'), fullName: z.string().trim().min(2).max(100), phone,
  line1: z.string().trim().min(5).max(200), line2: z.string().trim().max(200).optional(), city: z.string().trim().min(2).max(80),
  postalCode: z.string().trim().max(12).optional(), isDefault: z.boolean().optional(),
});
const addressPatch = addressBody.partial();
const myOrdersQuery = z.object({ ...paging });

// ---------- taxonomy / suppliers / purchase orders ----------
const slugRule = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes').max(100);
const optUrl = imageAddress.or(z.literal(''));
const taxonomyBody = z.object({
  name: z.string().trim().min(2).max(80), slug: slugRule.optional(), description: z.string().trim().max(1000).optional(),
  image: z.object({ url: optUrl.optional(), alt: z.string().max(200).optional() }).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(), isActive: z.boolean().optional(),
  seo: z.object({ title: z.string().max(120).optional(), description: z.string().max(300).optional() }).optional(),
  parentId: objectId.nullable().optional(), // categories only
});
const taxonomyPatch = taxonomyBody.partial();
const taxonomyQuery = z.object({ q: z.string().trim().max(80).optional(), active: bool, ...paging });
const supplierBody = z.object({
  name: z.string().trim().min(2).max(120), contactPerson: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(30).optional(), email: z.string().trim().email().max(200).optional().or(z.literal('')),
  address: z.string().trim().max(300).optional(), paymentTerms: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(), isActive: z.boolean().optional(),
});
const supplierPatch = supplierBody.partial();
const supplierQuery = z.object({ q: z.string().trim().max(80).optional(), active: bool, ...paging });
const poItems = z.array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(100000), costPerUnit: z.number().min(0).max(10000000) })).min(1).max(50);
const poCreate = z.object({ supplierId: objectId, items: poItems, expectedDate: z.coerce.date().optional() });
const poPatch = z.object({ supplierId: objectId, items: poItems, expectedDate: z.coerce.date().nullable() }).partial();
const poReceive = z.object({ items: z.array(z.object({ variantId: objectId, quantity: z.number().int().min(1).max(100000) })).min(1).max(50), confirmPassword });
const poQuery = z.object({ q: z.string().trim().max(40).optional(), status: z.enum(['Draft', 'Ordered', 'Partially Received', 'Received', 'Cancelled']).optional(), supplierId: objectId.optional(), ...paging });
const thresholdBody = z.object({ lowStockThreshold: z.number().int().min(0).max(100000), expectedUpdatedAt: z.coerce.date().optional() });

// ---------- Phase 7: returns & refunds ----------
const returnLines = z.array(z.object({ orderItemId: objectId, quantity: z.number().int().min(1).max(20) })).min(1, 'Choose at least one item').max(30);
const returnCreate = z.object({
  orderNumber: z.string().trim().toUpperCase().min(4).max(30),
  items: returnLines,
  reason: z.enum(C.RETURN_REASONS),
  details: z.string().trim().max(500).optional(),
}).superRefine((v, ctx) => {
  if (v.reason === 'Other' && !(v.details && v.details.length >= 5)) ctx.addIssue({ code: 'custom', path: ['details'], message: 'Please tell us a little more' });
});
const returnStatusBody = z.object({
  status: z.enum(['Approved', 'Rejected', 'Received']),
  note: z.string().trim().max(300).optional(),                 // shown to the customer
  condition: z.enum(C.RETURN_CONDITIONS).optional(),           // required when goods are received
}).superRefine((v, ctx) => {
  if (v.status === 'Rejected' && !v.note) ctx.addIssue({ code: 'custom', path: ['note'], message: 'Tell the customer why the return was declined' });
  if (v.status === 'Received' && !v.condition) ctx.addIssue({ code: 'custom', path: ['condition'], message: 'Say whether the items can be resold' });
});
const refundBody = z.object({
  amount: z.number().int('Enter a whole number of rupees').min(1, 'Enter an amount').max(10000000),
  method: z.enum(C.REFUND_METHODS),
  reference: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(3, 'Add a short reason').max(300),
  confirmPassword,
});
const returnsQuery = z.object({ q: z.string().trim().max(60).optional(), status: z.enum(C.RETURN_STATUSES).optional(), ...paging });
const myReturnsQuery = z.object({ orderNumber: z.string().trim().toUpperCase().max(30).optional(), ...paging });

// ---------- coupons (admin) ----------
const CR = require('../services/couponRules');
const optNum = (schema) => z.preprocess((v) => (v === undefined || v === '' ? undefined : v === null ? null : Number(v)), schema.nullable().optional());
const optDate = z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable().optional().or(z.null()));
const couponShape = z.object({
  code: z.string().trim().min(3).max(30).transform((v) => v.toUpperCase()),
  type: z.enum(CR.TYPES),
  value: num(z.number().min(0).max(10000000).default(0)),
  minOrder: num(z.number().min(0).max(10000000).default(0)),
  maxDiscount: optNum(z.number().positive().max(10000000)),
  firstOrderOnly: z.boolean().optional(),
  usageLimit: optNum(z.number().int().min(1).max(10000000)),
  perCustomerLimit: num(z.number().int().min(0).max(1000).default(1)),
  startsAt: optDate,
  expiresAt: optDate,
  isActive: z.boolean().optional(),
});
// Business rules (value range per type, dates) are checked by services/couponRules.crossFieldErrors; for a PATCH the service re-checks the MERGED coupon.
const couponBody = couponShape.superRefine((v, ctx) => {
  CR.crossFieldErrors(v).forEach((e) => ctx.addIssue({ code: 'custom', path: [e.path], message: e.message }));
});
const couponPatch = couponShape.partial();
const couponActiveBody = z.object({ isActive: z.boolean() });

const { SHIPMENT_STATUSES } = require('../services/shippingRules');
// ---- shipping (couriers, city zones, shipments). Only https tracking links that contain {trackingNumber} are accepted. ----
const trackingTemplate = z.string().trim().max(300).refine((v) => v === '' || (/^https:\/\//i.test(v) && v.includes('{trackingNumber}')), 'The tracking link must start with https:// and contain {trackingNumber}');
const courierBody = z.object({ name: z.string().trim().min(2).max(60), trackingUrlTemplate: trackingTemplate.optional(), isActive: z.boolean().optional() });
const courierPatch = courierBody.partial();
const zoneShape = z.object({
  zoneName: z.string().trim().min(2).max(60),
  cities: z.array(z.string().trim().min(2).max(60)).min(1, 'Add at least one city').max(100),
  method: z.string().trim().min(2).max(40),
  baseRate: num(z.number().int().min(0).max(100000)),
  freeAbove: optNum(z.number().int().min(0).max(10000000)), // empty / null = this zone is never free
  estDays: z.string().trim().max(40).optional(),
  isActive: z.boolean().optional(),
});
const shippingRateBody = zoneShape.extend({ method: z.string().trim().min(2).max(40).default('Standard') });
const shippingRatePatch = zoneShape.partial();
const courierRef = z.union([objectId, z.literal('')]).optional(); // '' clears the courier
const shipmentBody = z.object({
  courierId: courierRef, trackingNumber: z.string().trim().max(60).optional(),
  status: z.enum(SHIPMENT_STATUSES).optional(), note: z.string().trim().max(300).optional(),
});
const shipmentPatch = shipmentBody;

// ---- customers (staff screen). Only notes and group can be changed. ----
const { SEGMENTS: CUSTOMER_SEGMENTS } = require('../services/customerRules');
const customerQuery = z.object({ q: z.string().trim().max(60).optional(), segment: z.enum(CUSTOMER_SEGMENTS).optional(), ...paging });

// ---------- email archive and campaigns ----------
const emailContactsQuery = z.object({
  q: z.string().trim().max(100).optional(),
  consentStatus: z.enum(['not_consented', 'subscribed', 'unsubscribed']).optional(),
  ...paging,
});
const emailMarketingSubscribeBody = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().max(100).optional(),
});
const emailCampaignBody = z.object({
  name: z.string().trim().min(2).max(100),
  subject: z.string().trim().min(3).max(160),
  message: z.string().trim().min(10).max(4000),
  ctaText: z.string().trim().max(40).optional(),
  ctaUrl: z.string().trim().url().max(500).refine((v) => v.startsWith('https://'), 'CTA link must use HTTPS').optional(),
}).superRefine((v, ctx) => {
  if (v.ctaUrl && !v.ctaText) ctx.addIssue({ code: 'custom', path: ['ctaText'], message: 'Add button text for the CTA link.' });
});

const whatsappCampaignBody = z.object({
  name: z.string().trim().min(2).max(100),
  message: z.string().trim().min(5).max(500),
  promoCode: z.string().trim().max(40).optional().default(''),
  ctaUrl: z.string().trim().url().max(500)
    .refine((v) => /^https:\/\/(?:www\.)?afsanaperfumes\.store(?:[/:?#]|$)/i.test(v), 'Use the official AFSANA shop domain')
    .optional()
    .default('https://afsanaperfumes.store/shop'),
});
// ---- finance & expenses (dates are Pakistan calendar days written YYYY-MM-DD) ----
const FIN = require('../services/financeRules');
const dayKey = z.string().trim().refine(FIN.isRealDate, 'Use a real date like 2026-10-31');
const financeQuery = z.object({ period: z.enum(FIN.PERIODS).default('this_month'), from: dayKey.optional(), to: dayKey.optional() })
  .superRefine((v, ctx) => { if (v.period === 'custom' && !FIN.periodRange(v)) ctx.addIssue({ code: 'custom', path: ['from'], message: 'Choose a valid range (from before to, up to 366 days)' }); });
const expenseShape = z.object({
  category: z.enum(FIN.CATEGORIES), amount: num(z.number().int().min(1).max(100000000)), date: dayKey, description: z.string().trim().max(200).optional(),
});
const expenseBody = expenseShape;
const expensePatch = expenseShape.partial().refine((v) => Object.keys(v).length > 0, 'Nothing to change');
const expenseQuery = z.object({ category: z.enum(FIN.CATEGORIES).optional(), from: dayKey.optional(), to: dayKey.optional(), ...paging });
const manualJournalLine = z.object({
  account: z.string().trim().min(2).max(100),
  accountType: z.enum(['asset', 'liability', 'equity', 'income', 'expense']),
  debit: num(z.number().min(0).max(100000000).default(0)),
  credit: num(z.number().min(0).max(100000000).default(0)),
  note: z.string().trim().max(200).optional(),
}).superRefine((line, ctx) => {
  const debit = Number(line.debit) || 0;
  const credit = Number(line.credit) || 0;
  if ((debit > 0) === (credit > 0)) ctx.addIssue({ code: 'custom', path: ['debit'], message: 'Enter an amount on either Debit or Credit, not both.' });
});
const manualJournalEntryBody = z.object({
  date: dayKey,
  narration: z.string().trim().min(2).max(300),
  lines: z.array(manualJournalLine).min(2).max(30),
}).superRefine((entry, ctx) => {
  const debit = entry.lines.reduce((sum, line) => sum + (Number(line.debit) || 0), 0);
  const credit = entry.lines.reduce((sum, line) => sum + (Number(line.credit) || 0), 0);
  if (Math.abs(debit - credit) >= 0.005) ctx.addIssue({ code: 'custom', path: ['lines'], message: 'Total Debit and Credit must be equal before saving.' });
});


// ---- referral partners ----
const referralPartnerFields = {
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(3).max(30).transform((v) => v.toUpperCase()),
  platform: z.enum(['instagram','tiktok','youtube','facebook','other']).optional(),
  handle: z.string().trim().max(120).optional(),
  discountType: z.enum(['none','percentage','fixed','free_shipping']).default('none'),
  discountValue: num(z.number().min(0).max(10000000).default(0)),
  maxDiscount: optNum(z.number().min(0).max(10000000)),
  minOrder: num(z.number().min(0).max(10000000).default(0)),
  commissionType: z.enum(['percentage','fixed']).default('percentage'),
  commissionValue: num(z.number().min(0).max(10000000).default(0)),
  usageLimit: optNum(z.number().int().min(1).max(10000000)),
  perCustomerLimit: num(z.number().int().min(0).max(1000).default(0)),
  startsAt: optDate, expiresAt: optDate, isActive: z.boolean().optional(),
};
const referralPartnerBody = z.object(referralPartnerFields).superRefine((v, ctx) => {
  if (v.discountType === 'percentage' && (v.discountValue <= 0 || v.discountValue > 100)) ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Use a discount between 1 and 100 percent.' });
  if (v.commissionType === 'percentage' && v.commissionValue > 100) ctx.addIssue({ code: 'custom', path: ['commissionValue'], message: 'Commission cannot exceed 100 percent.' });
  if (v.startsAt && v.expiresAt && v.expiresAt <= v.startsAt) ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'Expiry must be after the start date.' });
});
const referralPartnerPatch = z.object({
  name: referralPartnerFields.name.optional(), platform: referralPartnerFields.platform,
  handle: referralPartnerFields.handle, discountType: referralPartnerFields.discountType.optional(),
  discountValue: referralPartnerFields.discountValue.optional(), maxDiscount: referralPartnerFields.maxDiscount,
  minOrder: referralPartnerFields.minOrder.optional(), commissionType: referralPartnerFields.commissionType.optional(),
  commissionValue: referralPartnerFields.commissionValue.optional(), usageLimit: referralPartnerFields.usageLimit,
  perCustomerLimit: referralPartnerFields.perCustomerLimit.optional(), startsAt: referralPartnerFields.startsAt,
  expiresAt: referralPartnerFields.expiresAt, isActive: referralPartnerFields.isActive,
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update');

// ---- reviews ----
const REVIEW = require('../services/reviewRules');
const reviewBody = z.object({ rating: z.number().int().min(1).max(5), title: z.string().trim().max(80).optional(), text: z.string().trim().max(1500).optional() });
const publicReviewsQuery = z.object({ ...paging });
const adminReviewsQuery = z.object({ status: z.enum(REVIEW.STATUSES).optional(), q: z.string().trim().max(60).optional(), ...paging });
const reviewStatusBody = z.object({ status: z.enum(REVIEW.MODERATION_TARGETS) });
const customerPatch = z.object({ notes: z.string().trim().max(2000).optional(), segment: z.enum(CUSTOMER_SEGMENTS).optional() })
  .refine((v) => v.notes !== undefined || v.segment !== undefined, 'Nothing to change');
const couponQuery = z.object({ q: z.string().trim().max(40).optional(), status: z.enum(CR.STATUSES).optional(), trash: bool, ...paging });

// ---------- CMS (banners / faqs / announcements) ----------
const CMS = require('../services/cmsRules');
const blank = (schema) => z.preprocess((v) => (v === '' ? null : v), schema.nullable().optional());
const cText = (max) => blank(z.string().trim().max(max));
const cUrl = blank(z.string().trim().max(500));
const cSort = z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(0).max(9999).optional());
const cmsShape = {
  banners: z.object({ heading: cText(120), subtitle: cText(200), buttonText: cText(40), buttonLink: cUrl,
    desktopImageUrl: cUrl, desktopImageAlt: cText(150), mobileImageUrl: cUrl, mobileImageAlt: cText(150),
    startsAt: optDate, endsAt: optDate, sortOrder: cSort, isActive: z.boolean().optional() }),
  faqs: z.object({ question: z.string().trim().max(200), answer: z.string().trim().max(2000), sortOrder: cSort, isActive: z.boolean().optional() }),
  announcements: z.object({ text: z.string().trim().max(160), link: cUrl, startsAt: optDate, endsAt: optDate, isActive: z.boolean().optional() }),
};
// ---------- visual homepage builder ----------
const homepageSectionTypes = ['hero','featured_collection','best_sellers','new_arrivals','under_2000','gift_boxes','testimonials','instagram','newsletter','video_banner','video_grid','image_banner','split_story','benefits','category_tiles','marquee','trust_grid','cinematic_statement','lookbook','values_grid','blog_grid','post_grid','promo_timer','offer_timer','community_pulse','footer_showcase','muse_scene','product_3d_showcase','fragrance_dna','interactive_gallery','scent_finder','ai_concierge','rich_text','faq','spacer','privilege_content'];
const homepageConfig = z.record(z.string(), z.any()).optional();
const homepageSectionShape = z.object({ type: z.enum(homepageSectionTypes), title: cText(120), config: homepageConfig, sortOrder: cSort, isEnabled: z.boolean().optional() });
const homepageSectionPatch = homepageSectionShape.partial();

// Shape here, business rules (required fields, links, dates) in services/cmsRules.crossFieldErrors; a PATCH is re-checked MERGED in cmsService.update.
const cmsBody = {}; const cmsPatch = {};
for (const r of CMS.RESOURCES) {
  if (r === 'homepage') { cmsBody[r] = homepageSectionShape; cmsPatch[r] = homepageSectionPatch; continue; }
  cmsBody[r] = cmsShape[r].superRefine((v, ctx) => CMS.crossFieldErrors(r, CMS.normalize(r, v)).forEach((e) => ctx.addIssue({ code: 'custom', path: [e.path], message: e.message })));
  cmsPatch[r] = cmsShape[r].partial();
}
const cmsActiveBody = z.object({ isActive: z.boolean() });

// ---------- store settings ----------
const sText = (n) => z.string().trim().max(n).default('');
const settingsStore = z.object({ name: z.string().trim().min(2).max(80), tagline: sText(120), phone: sText(30), whatsapp: sText(30),
  email: z.string().trim().max(120).refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Enter a valid email').default(''),
  address: sText(250), instagram: sText(200), facebook: sText(200), confirmPassword });
const settingsBank = z.object({ enabled: z.boolean(), bankName: sText(80), accountTitle: sText(100), accountNumber: sText(40), iban: sText(40), branch: sText(100), instructions: sText(300), confirmPassword })
  .superRefine((v, ctx) => { if (v.enabled && (!v.accountTitle || !(v.accountNumber || v.iban))) ctx.addIssue({ code: 'custom', path: ['accountTitle'], message: 'To show bank details, fill the account title and the account number or IBAN.' }); });
const settingsShipping = z.object({ flatRate: z.number().int().min(0).max(10000), freeAbove: z.number().int().min(0).max(1000000), confirmPassword });
const settingsReturns = z.object({ windowDays: z.number().int().min(1).max(90), confirmPassword });

// ---------- backup (owner export) ----------
const backupOverview = z.object({ confirmPassword });
const backupData = z.object({ name: z.string().trim().max(40), after: z.string().trim().max(40).optional(), limit: z.number().int().min(1).max(200).optional(), confirmPassword });
const backupPictures = z.object({ after: z.string().trim().max(40).optional(), limit: z.number().int().min(1).max(200).optional(), confirmPassword });


const purchaseRewardAdminQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['Unclaimed', 'Active', 'Redeemed', 'Expired', 'Revoked']).optional(),
  ...paging,
});
const purchaseRewardIssueBody = z.object({ orderNumber: z.string().trim().min(6).max(40) });
const purchaseRewardRevokeBody = z.object({ reason: z.string().trim().min(3).max(300) });
const purchaseRewardRequestBody = z.object({
  orderNumber: z.string().trim().min(6).max(40),
  email: z.string().trim().email().max(254),
});
const purchaseRewardVerifyBody = purchaseRewardRequestBody.extend({
  otp: z.string().regex(/^\d{6}$/),
});

module.exports = {
  purchaseRewardRequestBody, purchaseRewardVerifyBody, purchaseRewardAdminQuery, purchaseRewardIssueBody, purchaseRewardRevokeBody,
  settingsStore, settingsBank, settingsShipping, settingsReturns,
  backupOverview, backupData, backupPictures,
  uploadBody, videoUploadStartBody, videoUploadChunkBody,
  cmsBody, cmsPatch, cmsActiveBody, homepageSectionShape, homepageSectionPatch,
  couponBody, couponPatch, couponActiveBody, couponQuery,
  financeQuery, expenseBody, expensePatch, expenseQuery, manualJournalEntryBody, referralPartnerBody, referralPartnerPatch,
  customerQuery, customerPatch, emailContactsQuery, emailMarketingSubscribeBody, emailCampaignBody, whatsappCampaignBody,
  reviewBody, publicReviewsQuery, adminReviewsQuery, reviewStatusBody,
  courierBody, courierPatch, shippingRateBody, shippingRatePatch, shipmentBody, shipmentPatch,
  returnCreate, returnStatusBody, refundBody, returnsQuery, myReturnsQuery,
  quoteBody, cartBody, cartMergeBody, addressBody, addressPatch, myOrdersQuery,
  taxonomyBody, taxonomyPatch, taxonomyQuery, supplierBody, supplierPatch, supplierQuery, poCreate, poPatch, poReceive, poQuery, thresholdBody,
  changePasswordBody, staffQuery, staffCreate, staffPatch, staffProfile, staffPasswordBody, overrideBody, roleCreate, roleUpdate, historyQuery2, auditQuery,
  registerBody, customerLoginBody, profilePatch, customerChangePassword, forgotBody, verifyForgotBody, resetBody, offerLeadBody, offerLeadQuery,
  loginBody, productCreate, productPatch, variantCreate, variantPatch, publicProductsQuery, adminProductsQuery,
  adjustBody, inventoryQuery, historyQuery, checkoutBody, conciergeBody, trackQuery, ordersQuery, statusBody, noteBody, paymentBody,
};

const turnstileTokenBody = { turnstileToken: z.string().max(2048).optional() };
const loginTwoFactorVerifyBody = z.object({ email: z.string().trim().min(3).max(254), challengeId: z.string().regex(/^[a-f\d]{64}$/i), otp: z.string().regex(/^\d{6}$/), deviceId: z.string().min(20).max(128), ...turnstileTokenBody });
const forgotPasswordRequestBody = z.object({ email: z.string().trim().min(3).max(254), ...turnstileTokenBody });
const forgotPasswordVerifyBody = z.object({ email: z.string().trim().min(3).max(254), otp: z.string().regex(/^\d{6}$/), ...turnstileTokenBody });
const forgotPasswordResetBody = z.object({ email: z.string().trim().min(3).max(254), resetToken: z.string().regex(/^[a-f\d]{64}$/i), password: z.string().min(8).max(128), ...turnstileTokenBody });

module.exports.loginTwoFactorVerifyBody = loginTwoFactorVerifyBody;
module.exports.forgotPasswordRequestBody = forgotPasswordRequestBody;
module.exports.forgotPasswordVerifyBody = forgotPasswordVerifyBody;
module.exports.forgotPasswordResetBody = forgotPasswordResetBody;
