const { createHandler } = require('../../../middleware/withApi');
const R = require('../../../services/dashboardRules');
const { getDashboard } = require('../../../services/dashboardService');
const { getSecurityOverview } = require('../../../services/securityOverviewService');
const Traffic = require('../../../services/analyticsTrafficService');
const { z } = require('../../../validation/common');

const safePath = z.string().trim().max(220).refine((value) => value.startsWith('/') && !value.startsWith('//'), 'Invalid page path');
const eventBody = z.object({
  event: z.enum(['page_view','banner_view','heartbeat','engagement','product_view','add_to_cart','remove_from_cart','wishlist_add','begin_checkout','checkout_error','purchase','site_search','banner_click','cta_click','newsletter_signup','scent_finder_result','coupon_applied','js_error','api_error','image_error','not_found','page_performance']).optional().default('page_view'),
  sessionRef: z.string().trim().min(8).max(100),
  visitorRef: z.string().trim().min(8).max(100).optional().default(''),
  landingPath: safePath.optional().default('/'),
  path: safePath.optional().default('/'),
  utmSource: z.string().trim().max(100).optional().default(''),
  utmMedium: z.string().trim().max(100).optional().default(''),
  utmCampaign: z.string().trim().max(100).optional().default(''),
  referrerHost: z.string().trim().max(255).optional().default(''),
  affiliateCode: z.string().trim().max(60).optional().default(''),
  isNewVisitor: z.boolean().optional().default(false),
  activeSeconds: z.number().int().min(0).max(60).optional().default(0),
  productId: z.string().trim().max(80).optional(),
  productName: z.string().trim().max(120).optional(),
  productSlug: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  productPrice: z.number().min(0).max(10000000).optional(),
  quantity: z.number().int().min(0).max(99).optional(),
  query: z.string().trim().max(120).optional(),
  resultsCount: z.number().int().min(0).max(10000).optional(),
  bannerId: z.string().trim().max(100).optional(),
  bannerTitle: z.string().trim().max(160).optional(),
  buttonLabel: z.string().trim().max(120).optional(),
  targetPath: safePath.optional(),
  metric: z.string().trim().max(20).optional(),
  value: z.number().min(0).max(100000000).optional(),
  errorType: z.string().trim().max(60).optional(),
  errorMessage: z.string().trim().max(180).optional(),
  status: z.string().trim().max(40).optional(),
  orderValue: z.number().min(0).max(10000000).optional(),
  couponCode: z.string().trim().max(60).optional(),
  checkoutCity: z.string().trim().max(100).optional(),
  products: z.array(z.object({
    name: z.string().trim().max(120),
    quantity: z.number().int().min(0).max(99),
    lineTotal: z.number().min(0).max(10000000).optional().default(0),
  })).max(12).optional().default([]),
  scentFamily: z.string().trim().max(80).optional(),
  scentNotes: z.array(z.string().trim().max(60)).max(12).optional().default([]),
  isNoResults: z.boolean().optional().default(false),
}).strict();
const sourcesQuery = z.object({ days: z.coerce.number().int().min(7).max(90).default(30) });

const routes = [
  // Needs dashboard.view. Sections inside are ALSO checked: orders.view -> sales numbers / recent orders / top products, inventory.view -> low stock.
  // A section the role may not see comes back as null (the Dashboard shows "hidden"). Cost/profit/phone-type fields go through redact().
  { method: 'GET', path: '/dashboard', permission: ['dashboard', 'view'],
    handler: async ({ ctx }) => {
      const access = R.sectionAccess(ctx.perms.can);
      access.products = ctx.perms.can('products', 'view');
      access.customers = ctx.perms.can('customers', 'view');
      return { dashboard: await getDashboard({ access, uid: ctx.user._id, denied: ctx.perms.deniedFields }) };
    } },
  { method: 'GET', path: '/security', permission: ['security', 'view'],
    handler: async () => ({ security: await getSecurityOverview() }) },
  { method: 'GET', path: '/sources', permission: ['dashboard', 'view'], query: sourcesQuery,
    handler: async ({ query }) => ({ traffic: await Traffic.getTrafficSources(query.days) }) },
  { method: 'GET', path: '/insights', permission: ['dashboard', 'view'], query: sourcesQuery,
    handler: async ({ query }) => ({ insights: await Traffic.getAnalyticsInsights(query.days) }) },
  // Anonymous pseudonymous analytics. Geo is injected at the Cloudflare edge; IP and precise coordinates are not saved.
  { method: 'POST', path: '/events', public: true, body: eventBody, rateLimit: { limit: 180, windowMs: 60000 },
    handler: ({ body, req }) => Traffic.recordEvent(body, {
      country: req.headers['x-afsana-geo-country'], city: req.headers['x-afsana-geo-city'],
      region: req.headers['x-afsana-geo-region'], continent: req.headers['x-afsana-geo-continent'],
      timeZone: req.headers['x-afsana-geo-timezone'],
    }, req.headers['user-agent'] || '') },
];
exports.handler = createHandler('analytics', routes);
