const { createHandler } = require('../../../middleware/withApi');
const { E } = require('../../../middleware/errors');
const R = require('../../../services/dashboardRules');
const { getDashboard } = require('../../../services/dashboardService');
const { getSecurityOverview } = require('../../../services/securityOverviewService');
const Traffic = require('../../../services/analyticsTrafficService');
const { getAnalyticsAccess } = require('../../../services/analyticsAccess');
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
  apiPath: z.string().trim().max(180).optional(),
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
const eventBatchBody = z.object({
  events: z.array(eventBody).min(1).max(10),
}).strict();
const eventRequestBody = z.union([eventBody, eventBatchBody]);


function scopedInsights(data, access) {
  const out = { range: data.range, hasEnoughData: data.hasEnoughData, allowed: access };
  if (access.website) Object.assign(out, {
    overview: data.overview, daily: data.daily, sources: data.sources,
    countries: data.countries, countryGrowth: data.countryGrowth, cities: data.cities,
    devices: data.devices, browsers: data.browsers, operatingSystems: data.operatingSystems,
    landingPages: data.landingPages, exitPages: data.exitPages, durationBuckets: data.durationBuckets,
    popularHours: data.popularHours, pageEngagement: data.pageEngagement,
    vitals: data.vitals, apiHealth: data.apiHealth, errors: data.errors, availability: data.availability,
    trafficChange: data.trafficChange, latestSevenSessions: data.latestSevenSessions,
    previousSevenSessions: data.previousSevenSessions,
  });
  if (access.sales) Object.assign(out, {
    funnel: data.funnel, buyingHours: data.buyingHours, buyingDays: data.buyingDays,
    affiliates: data.affiliates, coupons: data.coupons, citySales: data.citySales,
    campaigns: data.campaigns, campaignRevenue: data.campaignRevenue,
    previousCampaignRevenue: data.previousCampaignRevenue, salesChange: data.salesChange,
    reports: data.reports, previous: data.previous,
  });
  if (access.products) Object.assign(out, {
    products: data.products, searches: data.searches, scentFinder: data.scentFinder,
    wishlistAdds: data.wishlistAdds, bundles: data.bundles, demandTrend: data.demandTrend,
    clicks: data.clicks, bannerPerformance: data.bannerPerformance,
  });
  if (access.customers) Object.assign(out, {
    newsletter: data.newsletter, repeatPurchases: data.repeatPurchases, retention: data.retention,
  });
  out.alerts = (data.alerts || []).filter((item) =>
    (access.website && ['traffic_spike','traffic_drop','website_errors','availability','country_growth'].includes(item.type)) ||
    (access.sales && ['sales_drop','cart_abandonment'].includes(item.type)) ||
    (access.products && item.type === 'top_product')
  );
  out.businessSummary = [
    ...(access.website ? ['Website visitor data is available in this report.'] : []),
    ...(access.sales ? ['Tracked sales and conversion data is available in this report.'] : []),
    ...(access.products ? ['Product interest data is available in this report.'] : []),
    ...(access.customers ? ['Customer retention data is available in this report.'] : []),
  ];
  return out;
}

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
  { method: 'GET', path: '/sources', permission: ['websiteAnalytics', 'view'], query: sourcesQuery,
    handler: async ({ query }) => ({ traffic: await Traffic.getTrafficSources(query.days) }) },
  { method: 'GET', path: '/insights', query: sourcesQuery,
    handler: async ({ ctx, query }) => {
      const access = getAnalyticsAccess(ctx.perms);
      if (!Object.values(access).some(Boolean)) throw E.forbidden('Analytics access has not been enabled for this account.');
      const data = await Traffic.getAnalyticsInsights(query.days);
      return { insights: scopedInsights(data, access) };
    } },
  // Anonymous pseudonymous analytics. Geo is injected at the Cloudflare edge; IP and precise coordinates are not saved.
  { method: 'POST', path: '/events', public: true, body: eventRequestBody, maxBodyBytes: 64000, rateLimit: { limit: 180, windowMs: 60000 },
    handler: ({ body, req }) => {
      const geo = {
        country: req.headers['x-afsana-geo-country'], city: req.headers['x-afsana-geo-city'],
        region: req.headers['x-afsana-geo-region'], continent: req.headers['x-afsana-geo-continent'],
        timeZone: req.headers['x-afsana-geo-timezone'],
      };
      const userAgent = req.headers['user-agent'] || '';
      return Array.isArray(body.events)
        ? Traffic.recordEvents(body.events, geo, userAgent)
        : Traffic.recordEvent(body, geo, userAgent);
    } },
];
exports.handler = createHandler('analytics', routes);
