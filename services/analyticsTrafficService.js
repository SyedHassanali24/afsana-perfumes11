const { AnalyticsEvent } = require('../database/models');
const { normalizeAttribution } = require('./trafficAttribution');

const SOURCE = {
  instagram: ['instagram', 'Instagram'], tiktok: ['tiktok', 'TikTok'],
  youtube: ['youtube', 'YouTube'], facebook: ['facebook', 'Facebook'],
  whatsapp: ['whatsapp', 'WhatsApp'], search: ['search', 'Search'],
  direct: ['direct', 'Direct'], email: ['email', 'Email'],
  referral: ['referral', 'Referral'], other_social: ['other_social', 'Other social'],
};
const clean = (value, max = 120) => String(value || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max);
const number = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const insightsCache = new Map();
const INSIGHTS_CACHE_TTL_MS = 15000;
const redactText = (value, max = 160) => clean(value, max)
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
  .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[redacted-number]');
const rounded = (value, digits = 1) => {
  const factor = Math.pow(10, digits);
  return Math.round(number(value) * factor) / factor;
};
const pct = (part, total) => total > 0 ? rounded((part / total) * 100) : 0;
const safeTargetPath = (value) => clean(value, 220).split(/[?#]/, 1)[0]
  .replace(/^\/order-success\/[^/]+\/?$/i, '/order-success/:orderNumber')
  .replace(/^\/account\/orders\/[^/]+\/?$/i, '/account/orders/:orderNumber');
const safeApiPath = (value) => {
  const path = clean(value, 220).split(/[?#]/, 1)[0] || '/';
  return path
    .replace(/\/orders\/(?!admin(?:\/|$)|track(?:\/|$))[^/]+/gi, '/orders/:ref')
    .replace(/\/orders\/track\/[^/]+/gi, '/orders/track/:ref')
    .replace(/\/products\/(?!admin(?:\/|$)|featured(?:\/|$))[^/]+/gi, '/products/:slug')
    .replace(/\/journal\/[^/]+/gi, '/journal/:slug')
    .replace(/(^|\/)([a-f0-9]{24}|\d+)(?=\/|$)/gi, '$1:id')
    .replace(/\/[^/]*[@%][^/]*(?=\/|$)/g, '/:value')
    .slice(0, 180) || '/';
};
const dateKey = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value || '').slice(0, 10);

function sourceIdentity(value) {
  const label = clean(value || 'Direct', 80) || 'Direct';
  const normalized = label.toLowerCase().replace(/[\s-]+/g, '_');
  const entry = SOURCE[normalized];
  if (entry) return { key: entry[0], label: entry[1] };
  if (normalized === 'other' || normalized === 'unknown') return { key: 'other', label: 'Other' };
  return { key: 'other', label };
}

function deviceDetails(userAgent) {
  const ua = clean(userAgent, 500).toLowerCase();
  const deviceType = /ipad|tablet|kindle|silk/.test(ua) ? 'Tablet' : /mobile|iphone|android/.test(ua) ? 'Mobile' : 'Desktop';
  const browser = /edg\//.test(ua) ? 'Edge' : /opr\/|opera/.test(ua) ? 'Opera' : /firefox\//.test(ua) ? 'Firefox' : /chrome\//.test(ua) && !/edg\//.test(ua) ? 'Chrome' : /safari\//.test(ua) && !/chrome\//.test(ua) ? 'Safari' : 'Other';
  const os = /windows/.test(ua) ? 'Windows' : /android/.test(ua) ? 'Android' : /iphone|ipad|ios/.test(ua) ? 'iOS' : /mac os|macintosh/.test(ua) ? 'macOS' : /linux/.test(ua) ? 'Linux' : 'Other';
  return { deviceType, browser, os };
}

const EVENT_TYPES = [
  'page_view', 'banner_view', 'heartbeat', 'engagement', 'product_view', 'add_to_cart', 'remove_from_cart',
  'wishlist_add', 'begin_checkout', 'checkout_error', 'purchase', 'site_search',
  'banner_click', 'cta_click', 'newsletter_signup', 'scent_finder_result', 'coupon_applied',
  'js_error', 'api_error', 'image_error', 'not_found', 'page_performance', 'availability_check',
];

function toEventDocument(input = {}, geo = {}, userAgent = '') {
  const event = EVENT_TYPES.includes(input.event) ? input.event : 'page_view';
  const attribution = normalizeAttribution(input);
  const device = deviceDetails(userAgent);
  const meta = {
    ...attribution,
    // Keep canonical page paths in meta because session analytics and the
    // Privilege QR dashboard aggregate on meta.path / meta.landingPath.
    path: safeTargetPath(input.path || '/'),
    landingPath: safeTargetPath(input.landingPath || input.path || '/'),
    isNewVisitor: input.isNewVisitor === true,
    activeSeconds: Math.min(60, Math.max(0, Math.round(number(input.activeSeconds)))),
    country: clean(geo.country, 80) || 'Unknown',
    city: clean(geo.city, 100) || 'Unknown',
    region: clean(geo.region, 100),
    continent: clean(geo.continent, 40),
    timeZone: clean(geo.timeZone, 80),
    deviceType: device.deviceType,
    browser: device.browser,
    os: device.os,
  };
  const allowedFields = [
    'productId','productName','productSlug','category','productPrice','quantity',
    'query','resultsCount','bannerId','bannerTitle','buttonLabel','targetPath',
    'metric','value','errorType','errorMessage','status','orderValue','couponCode','checkoutCity',
    'products','scentFamily','scentNotes','pageLoadMs','responseMs','httpStatus',
    'durationMs','campaignContent','affiliateCode','apiPath',
  ];
  for (const key of allowedFields) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (key === 'products' && Array.isArray(value)) {
      meta.products = value.slice(0, 12).map((item) => ({
        name: clean(item?.name, 120),
        quantity: Math.max(0, Math.min(99, Math.round(number(item?.quantity)))),
        lineTotal: Math.max(0, Math.min(10000000, number(item?.lineTotal))),
      })).filter((item) => item.name);
    } else if (key === 'scentNotes' && Array.isArray(value)) {
      meta.scentNotes = value.slice(0, 12).map((item) => clean(item, 60)).filter(Boolean);
    } else if (['productPrice','orderValue','value','pageLoadMs','responseMs','httpStatus','durationMs','quantity','resultsCount'].includes(key)) {
      meta[key] = Math.max(0, Math.min(100000000, number(value)));
    } else {
      meta[key] = key === 'targetPath' ? safeTargetPath(value) : key === 'apiPath' ? safeApiPath(value) : ['query','errorMessage','buttonLabel','bannerTitle'].includes(key) ? redactText(value, key === 'errorMessage' ? 180 : 120) : clean(value, 160);
    }
  }
  if (input.isNoResults === true) meta.isNoResults = true;
  return {
    event,
    sessionRef: clean(input.sessionRef, 100),
    visitorRef: clean(input.visitorRef, 100),
    meta,
  };
}

async function recordEvents(inputs = [], geo = {}, userAgent = '') {
  const documents = inputs.slice(0, 10).map((input) => toEventDocument(input, geo, userAgent));
  if (!documents.length) return { accepted: 0 };
  await AnalyticsEvent.insertMany(documents, { ordered: true });
  return { accepted: documents.length };
}

async function recordEvent(input = {}, geo = {}, userAgent = '') {
  await recordEvents([input], geo, userAgent);
  return { accepted: true };
}

async function recordPageView(input) {
  return recordEvent({ ...input, event: 'page_view' });
}

function sessionPipeline(from, to, now) {
  const activeSince = new Date(now.getTime() - 2 * 60 * 1000);
  return [
    { $match: { at: { $gte: from, $lt: to }, sessionRef: { $type: 'string', $ne: '' }, event: { $ne: 'availability_check' } } },
    { $sort: { at: 1 } },
    { $group: {
      _id: '$sessionRef',
      visitorRef: { $first: { $ifNull: ['$visitorRef', '$sessionRef'] } },
      isNewVisitor: { $first: { $ifNull: ['$meta.isNewVisitor', false] } },
      pageViews: { $sum: { $cond: [{ $eq: ['$event', 'page_view'] }, 1, 0] } },
      activeSeconds: { $sum: { $cond: [{ $eq: ['$event', 'engagement'] }, { $ifNull: ['$meta.activeSeconds', 0] }, 0] } },
      startedAt: { $min: '$at' },
      lastSeen: { $max: '$at' },
      landingPath: { $first: { $ifNull: ['$meta.landingPath', { $ifNull: ['$meta.path', '/'] }] } },
      exitPath: { $last: { $ifNull: ['$meta.path', '/'] } },
      source: { $first: { $ifNull: ['$meta.source', 'Direct'] } },
      medium: { $first: { $ifNull: ['$meta.medium', ''] } },
      campaign: { $first: { $ifNull: ['$meta.campaign', ''] } },
      country: { $first: { $ifNull: ['$meta.country', 'Unknown'] } },
      city: { $first: { $ifNull: ['$meta.city', 'Unknown'] } },
      region: { $first: { $ifNull: ['$meta.region', ''] } },
      deviceType: { $first: { $ifNull: ['$meta.deviceType', 'Unknown'] } },
      browser: { $first: { $ifNull: ['$meta.browser', 'Unknown'] } },
      os: { $first: { $ifNull: ['$meta.os', 'Unknown'] } },
      productViews: { $sum: { $cond: [{ $eq: ['$event', 'product_view'] }, 1, 0] } },
      addToCart: { $sum: { $cond: [{ $eq: ['$event', 'add_to_cart'] }, 1, 0] } },
      beginCheckout: { $sum: { $cond: [{ $eq: ['$event', 'begin_checkout'] }, 1, 0] } },
      purchases: { $sum: { $cond: [{ $eq: ['$event', 'purchase'] }, 1, 0] } },
      purchaseRevenue: { $sum: { $cond: [{ $eq: ['$event', 'purchase'] }, { $ifNull: ['$meta.orderValue', 0] }, 0] } },
      events: { $addToSet: '$event' },
      meaningfulEvents: { $sum: { $cond: [{ $in: ['$event', ['product_view','add_to_cart','remove_from_cart','wishlist_add','begin_checkout','checkout_error','purchase','site_search','banner_view','banner_click','cta_click','newsletter_signup','scent_finder_result','coupon_applied']] }, 1, 0] } },
      journey: { $push: { $cond: [{ $eq: ['$event', 'page_view'] }, { $ifNull: ['$meta.path', '/'] }, null] } },
    } },
    { $project: {
      _id: 1, visitorRef: 1, isNewVisitor: 1, pageViews: 1, activeSeconds: 1,
      startedAt: 1, lastSeen: 1, landingPath: 1, exitPath: 1, source: 1,
      medium: 1, campaign: 1, country: 1, city: 1, region: 1,
      deviceType: 1, browser: 1, os: 1, productViews: 1, addToCart: 1,
      beginCheckout: 1, purchases: 1, purchaseRevenue: 1, events: 1, meaningfulEvents: 1,
      journey: { $filter: { input: '$journey', as: 'path', cond: { $ne: ['$$path', null] } } },
      isActive: { $gte: ['$lastSeen', activeSince] },
    } },
    { $facet: {
      summary: [
        { $group: {
          _id: null,
          sessions: { $sum: 1 },
          visitors: { $addToSet: '$visitorRef' },
          newVisitorRefs: { $addToSet: { $cond: ['$isNewVisitor', '$visitorRef', null] } },
          pageViews: { $sum: '$pageViews' },
          totalActiveSeconds: { $sum: '$activeSeconds' },
          avgSessionSeconds: { $avg: '$activeSeconds' },
          singlePageSessions: { $sum: { $cond: [{ $eq: ['$pageViews', 1] }, 1, 0] } },
          bouncedSessions: { $sum: { $cond: [{ $and: [{ $eq: ['$pageViews', 1] }, { $lt: ['$activeSeconds', 10] }] }, 1, 0] } },
          engagedSessions: { $sum: { $cond: [{ $or: [{ $gte: ['$activeSeconds', 10] }, { $gt: ['$pageViews', 1] }, { $gt: ['$meaningfulEvents', 0] }] }, 1, 0] } },
          activeVisitorRefs: { $addToSet: { $cond: ['$isActive', '$visitorRef', null] } },
          productViewSessions: { $sum: { $cond: [{ $gt: ['$productViews', 0] }, 1, 0] } },
          cartSessions: { $sum: { $cond: [{ $gt: ['$addToCart', 0] }, 1, 0] } },
          checkoutSessions: { $sum: { $cond: [{ $gt: ['$beginCheckout', 0] }, 1, 0] } },
          purchaseSessions: { $sum: { $cond: [{ $gt: ['$purchases', 0] }, 1, 0] } },
        } },
        { $project: {
          _id: 0, sessions: 1, pageViews: 1, totalActiveSeconds: 1, avgSessionSeconds: 1,
          singlePageSessions: 1, bouncedSessions: 1, engagedSessions: 1,
          visitors: { $size: '$visitors' },
          newVisitors: { $size: { $setDifference: ['$newVisitorRefs', [null]] } },
          activeVisitors: { $size: { $setDifference: ['$activeVisitorRefs', [null]] } },
          productViewSessions: 1, cartSessions: 1, checkoutSessions: 1, purchaseSessions: 1,
        } },
      ],
      daily: [
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$startedAt', timezone: 'Asia/Karachi' } }, sessions: { $sum: 1 }, pageViews: { $sum: '$pageViews' } } },
        { $project: { _id: 0, date: '$_id', sessions: 1, pageViews: 1 } },
        { $sort: { date: 1 } },
      ],
      sources: [
        { $group: { _id: '$source', sessions: { $sum: 1 }, pageViews: { $sum: '$pageViews' }, purchases: { $sum: '$purchases' }, purchaseRevenue: { $sum: '$purchaseRevenue' } } },
        { $project: { _id: 0, source: '$_id', sessions: 1, pageViews: 1, purchases: 1, purchaseRevenue: 1 } },
        { $sort: { sessions: -1 } },
      ],
      campaigns: [
        { $match: { campaign: { $ne: '' } } },
        { $group: { _id: { source: '$source', campaign: '$campaign', medium: '$medium' }, sessions: { $sum: 1 }, purchases: { $sum: '$purchases' }, purchaseRevenue: { $sum: '$purchaseRevenue' } } },
        { $project: { _id: 0, source: '$_id.source', campaign: '$_id.campaign', medium: '$_id.medium', sessions: 1, purchases: 1, purchaseRevenue: 1 } },
        { $sort: { sessions: -1 } },
        { $limit: 20 },
      ],
      countries: [
        { $group: { _id: '$country', visitors: { $addToSet: '$visitorRef' }, sessions: { $sum: 1 }, purchases: { $sum: '$purchases' } } },
        { $project: { _id: 0, country: '$_id', visitors: { $size: '$visitors' }, sessions: 1, purchases: 1 } },
        { $sort: { visitors: -1 } }, { $limit: 15 },
      ],
      cities: [
        { $group: { _id: { country: '$country', city: '$city', region: '$region' }, visitors: { $addToSet: '$visitorRef' }, sessions: { $sum: 1 }, purchases: { $sum: '$purchases' } } },
        { $project: { _id: 0, country: '$_id.country', city: '$_id.city', region: '$_id.region', visitors: { $size: '$visitors' }, sessions: 1, purchases: 1 } },
        { $sort: { visitors: -1 } }, { $limit: 20 },
      ],
      devices: [
        { $group: { _id: '$deviceType', visitors: { $addToSet: '$visitorRef' }, sessions: { $sum: 1 } } },
        { $project: { _id: 0, device: '$_id', visitors: { $size: '$visitors' }, sessions: 1 } },
        { $sort: { visitors: -1 } },
      ],
      browsers: [
        { $group: { _id: '$browser', sessions: { $sum: 1 } } },
        { $project: { _id: 0, browser: '$_id', sessions: 1 } }, { $sort: { sessions: -1 } },
      ],
      operatingSystems: [
        { $group: { _id: '$os', sessions: { $sum: 1 } } },
        { $project: { _id: 0, os: '$_id', sessions: 1 } }, { $sort: { sessions: -1 } },
      ],
      landingPages: [
        { $group: { _id: '$landingPath', sessions: { $sum: 1 } } },
        { $project: { _id: 0, path: '$_id', sessions: 1 } }, { $sort: { sessions: -1 } }, { $limit: 12 },
      ],
      exitPages: [
        { $group: { _id: '$exitPath', exits: { $sum: 1 } } },
        { $project: { _id: 0, path: '$_id', exits: 1 } }, { $sort: { exits: -1 } }, { $limit: 12 },
      ],
      durationBuckets: [
        { $bucket: {
          groupBy: '$activeSeconds', boundaries: [0, 10, 30, 60, 180, 600, 3600],
          default: '3600+', output: { sessions: { $sum: 1 } },
        } },
        { $project: { _id: 0, bucket: '$_id', sessions: 1 } },
      ],
      popularHours: [
        { $group: { _id: { $hour: { date: '$startedAt', timezone: 'Asia/Karachi' } }, sessions: { $sum: 1 } } },
        { $project: { _id: 0, hour: '$_id', sessions: 1 } }, { $sort: { hour: 1 } },
      ],
      journeys: [
        { $project: { journey: { $slice: ['$journey', 0, 5] } } },
        { $match: { 'journey.1': { $exists: true } } },
        { $group: { _id: '$journey', sessions: { $sum: 1 } } },
        { $sort: { sessions: -1 } }, { $limit: 10 },
      ],
      retention: [
        { $group: { _id: '$visitorRef', sessions: { $sum: 1 } } },
        { $group: { _id: { $switch: { branches: [
          { case: { $eq: ['$sessions', 1] }, then: '1 visit' },
          { case: { $lte: ['$sessions', 3] }, then: '2–3 visits' },
        ], default: '4+ visits' } }, visitors: { $sum: 1 } } },
        { $project: { _id: 0, segment: '$_id', visitors: 1 } },
      ],
    } },
  ];
}

async function getSessionStats(from, to, now) {
  const [result] = await AnalyticsEvent.aggregate(sessionPipeline(from, to, now));
  return result || {};
}

async function getCount(from, to, eventFilter = null) {
  const match = { at: { $gte: from, $lt: to }, sessionRef: { $type: 'string', $ne: '' } };
  if (eventFilter) match.event = eventFilter;
  const [row] = await AnalyticsEvent.aggregate([
    { $match: match },
    { $group: { _id: '$sessionRef' } },
    { $count: 'sessions' },
  ]);
  return number(row?.sessions);
}

async function getTrafficSources(days = 30, now = new Date()) {
  const safeDays = Math.min(90, Math.max(7, Number(days) || 30));
  const to = new Date(now);
  const from = new Date(to.getTime() - safeDays * 24 * 60 * 60 * 1000);
  const [result] = await AnalyticsEvent.aggregate([
    { $match: { event: 'page_view', at: { $gte: from, $lt: to }, sessionRef: { $type: 'string' } } },
    { $facet: {
      summary: [
        { $group: { _id: null, pageViews: { $sum: 1 }, sessions: { $addToSet: '$sessionRef' } } },
        { $project: { _id: 0, pageViews: 1, visits: { $size: '$sessions' } } },
      ],
      sources: [
        { $group: { _id: { $ifNull: ['$meta.source', 'Direct'] }, pageViews: { $sum: 1 }, sessions: { $addToSet: '$sessionRef' } } },
        { $project: { _id: 0, source: '$_id', pageViews: 1, visits: { $size: '$sessions' } } },
        { $sort: { visits: -1, source: 1 } },
      ],
      daily: [
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$at', timezone: 'Asia/Karachi' } }, sessions: { $addToSet: '$sessionRef' } } },
        { $project: { _id: 0, date: '$_id', visits: { $size: '$sessions' } } }, { $sort: { date: 1 } },
      ],
      landingPages: [
        { $group: { _id: { $ifNull: ['$meta.landingPath', '/'] }, sessions: { $addToSet: '$sessionRef' } } },
        { $project: { _id: 0, path: '$_id', visits: { $size: '$sessions' } } }, { $sort: { visits: -1 } }, { $limit: 12 },
      ],
    } },
  ]);
  const summary = result?.summary?.[0] || { pageViews: 0, visits: 0 };
  const totalVisits = summary.visits || 0;
  const sources = (result?.sources || []).map((item) => {
    const identity = sourceIdentity(item.source);
    const share = totalVisits ? Math.round((item.visits / totalVisits) * 1000) / 10 : 0;
    return {
      ...identity, source: item.source,
      visits: item.visits || 0, pageViews: item.pageViews || 0, share,
      views: item.pageViews || 0, uniqueSessions: item.visits || 0,
    };
  });
  return {
    range: { days: safeDays, from: from.toISOString(), to: to.toISOString() },
    visits: totalVisits, pageViews: summary.pageViews || 0, totalViews: summary.pageViews || 0,
    uniqueSessions: totalVisits, sources, daily: result?.daily || [], landingPages: result?.landingPages || [],
  };
}

async function buildAnalyticsInsights(days = 30, now = new Date()) {
  const safeDays = Math.min(90, Math.max(7, Number(days) || 30));
  const to = new Date(now);
  const from = new Date(to.getTime() - safeDays * 86400000);
  const previousFrom = new Date(from.getTime() - safeDays * 86400000);
  const previousTo = from;
  const [
    current, previous, products, searches, clicks, bannerPerformance, vitals, errors, scentFinder,
    coupons, citySales, productSessions, wishlistAdds, newsletter, repeatPurchaseRows,
    buyingHours, buyingDays, affiliates, pageEngagement, uptime,
  ] = await Promise.all([
    getSessionStats(from, to, to),
    getSessionStats(previousFrom, previousTo, from),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: { $in: ['product_view', 'add_to_cart'] } } },
      { $group: { _id: '$meta.productName', slug: { $first: '$meta.productSlug' }, category: { $first: '$meta.category' },
        views: { $sum: { $cond: [{ $eq: ['$event', 'product_view'] }, 1, 0] } },
        addToCart: { $sum: { $cond: [{ $eq: ['$event', 'add_to_cart'] }, 1, 0] } } } },
      { $project: { _id: 0, name: '$_id', slug: 1, category: 1, views: 1, addToCart: 1,
        interestRate: { $cond: [{ $gt: ['$views', 0] }, { $multiply: [{ $divide: ['$addToCart', '$views'] }, 100] }, 0] } } },
      { $sort: { views: -1 } }, { $limit: 12 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: 'site_search' } },
      { $group: { _id: '$meta.query', searches: { $sum: 1 }, noResults: { $sum: { $cond: [{ $eq: ['$meta.resultsCount', 0] }, 1, 0] } } } },
      { $project: { _id: 0, query: '$_id', searches: 1, noResults: 1 } }, { $sort: { searches: -1 } }, { $limit: 15 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: { $in: ['banner_click', 'cta_click'] } } },
      { $group: { _id: { type: '$event', label: '$meta.buttonLabel', title: '$meta.bannerTitle' }, clicks: { $sum: 1 }, sessions: { $addToSet: '$sessionRef' } } },
      { $project: { _id: 0, type: '$_id.type', label: { $ifNull: ['$_id.label', '$_id.title'] }, clicks: 1, sessions: { $size: '$sessions' } } },
      { $sort: { clicks: -1 } }, { $limit: 15 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: { $in: ['banner_view', 'banner_click'] } } },
      { $group: { _id: '$meta.bannerTitle', impressions: { $sum: { $cond: [{ $eq: ['$event', 'banner_view'] }, 1, 0] } }, clicks: { $sum: { $cond: [{ $eq: ['$event', 'banner_click'] }, 1, 0] } }, sessions: { $addToSet: '$sessionRef' } } },
      { $project: { _id: 0, bannerTitle: '$_id', impressions: 1, clicks: 1, sessions: { $size: '$sessions' }, ctr: { $cond: [{ $gt: ['$impressions', 0] }, { $multiply: [{ $divide: ['$clicks', '$impressions'] }, 100] }, 0] } } },
      { $sort: { impressions: -1 } }, { $limit: 15 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: 'page_performance', 'meta.metric': { $in: ['LCP', 'INP', 'CLS', 'TTFB', 'FCP', 'LOAD', 'API_TOTAL'] } } },
      { $group: { _id: { metric: '$meta.metric', path: '$meta.path', device: '$meta.deviceType' }, average: { $avg: '$meta.value' }, samples: { $sum: 1 }, maximum: { $max: '$meta.value' } } },
      { $project: { _id: 0, metric: '$_id.metric', path: '$_id.path', device: '$_id.device', average: 1, samples: 1, maximum: 1 } },
      { $sort: { metric: 1, average: -1 } },
    ]),
    // Keep every grouped error for accurate totals; the UI limits only its visible top rows.
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: { $in: ['js_error', 'api_error', 'image_error', 'checkout_error', 'not_found'] } } },
      { $group: { _id: { type: '$event', path: '$meta.path', apiPath: '$meta.apiPath', message: '$meta.errorMessage', errorType: '$meta.errorType', status: '$meta.status' }, count: { $sum: 1 }, latest: { $max: '$at' } } },
      { $project: { _id: 0, type: '$_id.type', path: '$_id.path', apiPath: '$_id.apiPath', message: '$_id.message', errorType: '$_id.errorType', status: '$_id.status', count: 1, latest: 1 } },
      { $sort: { count: -1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: 'scent_finder_result' } },
      { $group: { _id: '$meta.scentFamily', results: { $sum: 1 }, sessions: { $addToSet: '$sessionRef' } } },
      { $project: { _id: 0, scentFamily: '$_id', results: 1, visitors: { $size: '$sessions' } } },
      { $sort: { results: -1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: 'purchase', 'meta.couponCode': { $ne: '' } } },
      { $group: { _id: '$meta.couponCode', uses: { $sum: 1 }, revenue: { $sum: '$meta.orderValue' } } },
      { $project: { _id: 0, coupon: '$_id', uses: 1, revenue: 1 } }, { $sort: { uses: -1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: 'purchase' } },
      { $group: { _id: { country: '$meta.country', city: '$meta.checkoutCity' }, orders: { $sum: 1 }, revenue: { $sum: '$meta.orderValue' } } },
      { $project: { _id: 0, country: '$_id.country', city: '$_id.city', orders: 1, revenue: 1 } }, { $sort: { revenue: -1 } }, { $limit: 20 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, event: { $in: ['product_view', 'purchase'] } } },
      { $group: { _id: '$sessionRef', products: { $addToSet: '$meta.productName' } } },
      { $match: { 'products.1': { $exists: true } } }, { $limit: 5000 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'wishlist_add', at: { $gte: from, $lt: to } } },
      { $group: { _id: '$meta.productName', productId: { $first: '$meta.productId' }, saves: { $sum: 1 } } },
      { $project: { _id: 0, name: '$_id', productId: 1, saves: 1 } },
      { $sort: { saves: -1 } }, { $limit: 12 },
    ]),

    AnalyticsEvent.aggregate([
      { $match: { event: 'newsletter_signup', at: { $gte: from, $lt: to } } },
      { $group: { _id: null, signups: { $sum: 1 }, visitors: { $addToSet: '$visitorRef' } } },
      { $project: { _id: 0, signups: 1, uniqueVisitors: { $size: '$visitors' } } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'purchase', visitorRef: { $type: 'string', $ne: '' }, at: { $gte: from, $lt: to } } },
      { $group: { _id: '$visitorRef', orders: { $sum: 1 } } },
      { $group: { _id: null, purchasers: { $sum: 1 }, repeatPurchasers: { $sum: { $cond: [{ $gt: ['$orders', 1] }, 1, 0] } }, orderEvents: { $sum: '$orders' } } },
      { $project: { _id: 0, purchasers: 1, repeatPurchasers: 1, orderEvents: 1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'purchase', at: { $gte: from, $lt: to } } },
      { $group: { _id: { $hour: { date: '$at', timezone: 'Asia/Karachi' } }, orders: { $sum: 1 }, revenue: { $sum: '$meta.orderValue' } } },
      { $project: { _id: 0, hour: '$_id', orders: 1, revenue: 1 } },
      { $sort: { hour: 1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'purchase', at: { $gte: from, $lt: to } } },
      { $group: { _id: { $dayOfWeek: { date: '$at', timezone: 'Asia/Karachi' } }, orders: { $sum: 1 }, revenue: { $sum: '$meta.orderValue' } } },
      { $project: { _id: 0, day: '$_id', orders: 1, revenue: 1 } },
      { $sort: { day: 1 } },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: from, $lt: to }, 'meta.affiliateCode': { $type: 'string', $ne: '' } } },
      { $group: { _id: '$meta.affiliateCode', visitors: { $addToSet: '$visitorRef' }, sessions: { $addToSet: '$sessionRef' }, purchases: { $sum: { $cond: [{ $eq: ['$event', 'purchase'] }, 1, 0] } }, purchaseRevenue: { $sum: { $cond: [{ $eq: ['$event', 'purchase'] }, { $ifNull: ['$meta.orderValue', 0] }, 0] } } } },
      { $project: { _id: 0, code: '$_id', visitors: { $size: '$visitors' }, sessions: { $size: '$sessions' }, purchases: 1, purchaseRevenue: 1 } },
      { $sort: { purchases: -1, sessions: -1 } },
      { $limit: 20 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'engagement', at: { $gte: from, $lt: to }, 'meta.path': { $type: 'string', $ne: '' } } },
      { $group: { _id: '$meta.path', activeSeconds: { $sum: '$meta.activeSeconds' }, sessions: { $addToSet: '$sessionRef' } } },
      { $project: { _id: 0, path: '$_id', activeSeconds: 1, sessions: { $size: '$sessions' }, averageSeconds: { $cond: [{ $gt: [{ $size: '$sessions' }, 0] }, { $divide: ['$activeSeconds', { $size: '$sessions' }] }, 0] } } },
      { $sort: { averageSeconds: -1 } }, { $limit: 20 },
    ]),
    AnalyticsEvent.aggregate([
      { $match: { event: 'availability_check', at: { $gte: from, $lt: to } } },
      { $group: { _id: null, checks: { $sum: 1 }, passed: { $sum: { $cond: [{ $eq: ['$meta.ok', true] }, 1, 0] } },
        averageResponseMs: { $avg: '$meta.responseMs' }, lastCheckAt: { $max: '$at' } } },
      { $project: { _id: 0, checks: 1, passed: 1, averageResponseMs: 1, lastCheckAt: 1 } },
    ]),
  ]);
  const summary = current.summary?.[0] || {};
  const prevSummary = previous.summary?.[0] || {};
  const sessions = number(summary.sessions);
  const visitors = number(summary.visitors);
  const newVisitors = Math.min(visitors, number(summary.newVisitors));
  const returningVisitors = Math.max(0, visitors - newVisitors);
  const cartSessions = number(summary.cartSessions);
  const checkoutSessions = number(summary.checkoutSessions);
  const purchaseSessions = number(summary.purchaseSessions);
  const funnel = {
    productViewSessions: number(summary.productViewSessions),
    cartSessions,
    checkoutSessions,
    purchaseSessions,
    productToCartRate: pct(cartSessions, number(summary.productViewSessions)),
    cartToCheckoutRate: pct(checkoutSessions, cartSessions),
    checkoutToPurchaseRate: pct(purchaseSessions, checkoutSessions),
    cartAbandonmentRate: pct(Math.max(0, cartSessions - purchaseSessions), cartSessions),
    checkoutAbandonmentRate: pct(Math.max(0, checkoutSessions - purchaseSessions), checkoutSessions),
  };
  const sourceRows = (current.sources || []).map((item) => {
    const identity = sourceIdentity(item._id);
    return { key: identity.key, source: identity.label, sessions: item.sessions, pageViews: item.pageViews, purchases: item.purchases, purchaseRevenue: number(item.purchaseRevenue), share: pct(item.sessions, sessions) };
  });
  const campaignRows = (current.campaigns || []).map((item) => ({
    source: item.source, campaign: item.campaign, medium: item.medium, sessions: item.sessions,
    purchases: item.purchases, purchaseRevenue: number(item.purchaseRevenue), conversionRate: pct(item.purchases, item.sessions),
  }));
  const productBundleCounts = new Map();
  (productSessions || []).forEach((row) => {
    const names = (row.products || []).filter(Boolean).sort();
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      const key = names[i] + ' + ' + names[j];
      productBundleCounts.set(key, (productBundleCounts.get(key) || 0) + 1);
    }
  });
  const bundles = [...productBundleCounts.entries()].map(([pair, sessions]) => ({ pair, sessions })).sort((a, b) => b.sessions - a.sessions).slice(0, 10);
  const availabilityRow = uptime?.[0] || {};
  const uptimePercent = availabilityRow.checks ? rounded((availabilityRow.passed / availabilityRow.checks) * 100, 2) : null;
  const daily = (current.daily || []).map((row) => ({ ...row, date: dateKey(row.date) }));
  const productViews7 = products.reduce((sum, item) => sum + number(item.views), 0);
  const latestSeven = daily.slice(-7).reduce((sum, item) => sum + item.sessions, 0);
  const previousSeven = daily.slice(-14, -7).reduce((sum, item) => sum + item.sessions, 0);
  const previousSessions = number(prevSummary.sessions);
  const trafficChange = previousSessions > 0 ? rounded(((sessions - previousSessions) / previousSessions) * 100) : null;
  const previousPurchaseRevenue = await AnalyticsEvent.aggregate([
    { $match: { at: { $gte: previousFrom, $lt: previousTo }, event: 'purchase' } },
    { $group: { _id: null, revenue: { $sum: '$meta.orderValue' }, purchases: { $sum: 1 } } },
  ]);
  const purchaseRevenueRow = await AnalyticsEvent.aggregate([
    { $match: { at: { $gte: from, $lt: to }, event: 'purchase' } },
    { $group: { _id: null, revenue: { $sum: '$meta.orderValue' }, purchases: { $sum: 1 } } },
  ]);
  const currentSales = purchaseRevenueRow?.[0] || {};
  const previousSales = previousPurchaseRevenue?.[0] || {};
  const salesChange = number(previousSales.revenue) > 0 ? rounded(((number(currentSales.revenue) - number(previousSales.revenue)) / number(previousSales.revenue)) * 100) : null;
  const previousCountryVisitors = new Map((previous.countries || []).map((item) => [String(item.country || ''), number(item.visitors)]));
  const countryGrowth = (current.countries || []).map((item) => {
    const prior = previousCountryVisitors.get(String(item.country || '')) || 0;
    return { country: item.country, visitors: number(item.visitors), previousVisitors: prior, growthPct: prior > 0 ? rounded(((number(item.visitors) - prior) / prior) * 100) : null };
  }).sort((a, b) => b.visitors - a.visitors).slice(0, 10);
  const errorsCount = (errors || []).reduce((sum, row) => sum + number(row.count), 0);
  const apiErrors = (errors || []).filter((row) => row.type === 'api_error').reduce((sum, row) => sum + number(row.count), 0);
  const apiRequests = (vitals || []).filter((row) => row.metric === 'API_TOTAL').reduce((sum, row) => sum + number(row.average) * number(row.samples), 0);
  const apiFailureRate = apiRequests > 0 ? pct(apiErrors, apiRequests) : null;
  const alerts = [];
  if (trafficChange !== null && trafficChange >= 50) alerts.push({ type: 'traffic_spike', severity: 'info', title: 'Traffic spike', detail: 'Visits are up ' + trafficChange + '% compared with the previous equal-length period.' });
  if (trafficChange !== null && trafficChange <= -30) alerts.push({ type: 'traffic_drop', severity: 'warning', title: 'Traffic drop', detail: 'Visits are down ' + Math.abs(trafficChange) + '% compared with the previous equal-length period.' });
  if (salesChange !== null && salesChange <= -20) alerts.push({ type: 'sales_drop', severity: 'warning', title: 'Attributed sales are down', detail: 'Tracked purchase revenue is down ' + Math.abs(salesChange) + '% versus the previous period.' });
  const growingCountry = countryGrowth.find((item) => item.previousVisitors > 0 && item.growthPct >= 50 && item.visitors >= 5);
  if (growingCountry) alerts.push({ type: 'country_growth', severity: 'info', title: 'Audience growing in ' + growingCountry.country, detail: growingCountry.visitors + ' visitors were recorded, up ' + growingCountry.growthPct + '% versus the previous period.' });
  if (funnel.cartAbandonmentRate >= 65 && cartSessions >= 5) alerts.push({ type: 'cart_abandonment', severity: 'warning', title: 'High cart abandonment', detail: Math.round(funnel.cartAbandonmentRate) + '% of sessions that add to cart do not complete a purchase.' });
  if ((products?.[0]?.views || 0) > 0) alerts.push({ type: 'top_product', severity: 'info', title: 'Most viewed fragrance', detail: products[0].name + ' has ' + products[0].views + ' tracked product views.' });
  if (errorsCount >= 5) alerts.push({ type: 'website_errors', severity: 'warning', title: 'Website errors detected', detail: errorsCount + ' browser-side errors were recorded in this period.' });
  if (uptimePercent !== null && uptimePercent < 99) alerts.push({ type: 'availability', severity: 'critical', title: 'Availability checks failed', detail: 'Observed availability was ' + uptimePercent + '% during the selected period.' });
  const weeklyFrom = new Date(to.getTime() - 7 * 86400000);
  const monthFrom = new Date(to.getTime() - 30 * 86400000);
  const [weeklyStats, monthlyStats, weeklySales, monthlySales] = await Promise.all([
    safeDays === 7 ? Promise.resolve(current) : getSessionStats(weeklyFrom, to, to),
    safeDays === 30 ? Promise.resolve(current) : getSessionStats(monthFrom, to, to),
    AnalyticsEvent.aggregate([
      { $match: { at: { $gte: weeklyFrom, $lt: to }, event: 'purchase' } },
      { $group: { _id: null, revenue: { $sum: '$meta.orderValue' }, purchases: { $sum: 1 } } },
    ]),
    safeDays === 30 ? Promise.resolve(purchaseRevenueRow) : AnalyticsEvent.aggregate([
      { $match: { at: { $gte: monthFrom, $lt: to }, event: 'purchase' } },
      { $group: { _id: null, revenue: { $sum: '$meta.orderValue' }, purchases: { $sum: 1 } } },
    ]),
  ]);
  const weekSummary = weeklyStats.summary?.[0] || {};
  const monthSummary = monthlyStats.summary?.[0] || {};
  const weekSales = weeklySales?.[0] || {};
  const monthSales = monthlySales?.[0] || {};
  const weekly = {
    sessions: number(weekSummary.sessions),
    pageViews: number(weekSummary.pageViews),
    purchases: number(weekSales.purchases),
    purchaseRevenue: number(weekSales.revenue),
  };
  const monthly = {
    sessions: number(monthSummary.sessions),
    pageViews: number(monthSummary.pageViews),
    visitors: number(monthSummary.visitors),
    purchases: number(monthSales.purchases),
    purchaseRevenue: number(monthSales.revenue),
    conversionRate: pct(number(monthSummary.purchaseSessions), number(monthSummary.sessions)),
  };
  const summaryText = [];
  if (sessions) summaryText.push('AFSANA recorded ' + sessions + ' sessions from ' + visitors + ' anonymous browsers in the selected period.');
  if (returningVisitors) summaryText.push(returningVisitors + ' visitors returned after an earlier visit.');
  if (funnel.cartSessions) summaryText.push('Cart abandonment is ' + Math.round(funnel.cartAbandonmentRate) + '% across ' + cartSessions + ' sessions that added an item.');
  if (products?.[0]) summaryText.push(products[0].name + ' is the most viewed product in this report.');
  if (!sessions) summaryText.push('No visitor data has been recorded in this period yet. New analytics starts after deployment.');
  return {
    range: { days: safeDays, from: from.toISOString(), to: to.toISOString() },
    overview: {
      sessions, visitors, newVisitors, returningVisitors, newShare: pct(newVisitors, visitors),
      returningShare: pct(returningVisitors, visitors), pageViews: number(summary.pageViews),
      avgSessionSeconds: rounded(summary.avgSessionSeconds || 0, 0),
      avgPageViewsPerSession: sessions ? rounded(number(summary.pageViews) / sessions, 2) : 0,
      engagedSessions: number(summary.engagedSessions),
      engagementRate: pct(number(summary.engagedSessions), sessions),
      bounceRate: pct(number(summary.bouncedSessions), sessions),
      activeVisitors: number(summary.activeVisitors),
    },
    daily,
    sources: sourceRows,
    countries: (current.countries || []).map((item) => ({ ...item, share: pct(item.visitors, visitors) })),
    countryGrowth,
    countryGrowth,
    cities: current.cities || [],
    devices: current.devices || [],
    browsers: current.browsers || [],
    operatingSystems: current.operatingSystems || [],
    landingPages: current.landingPages || [],
    exitPages: current.exitPages || [],
    durationBuckets: (current.durationBuckets || []).map((item) => ({
      label: item.bucket === '3600+' ? '1h+' : item.bucket === 600 ? '10–60m' : item.bucket === 180 ? '3–10m' : item.bucket === 60 ? '1–3m' : item.bucket === 30 ? '30–60s' : item.bucket === 10 ? '10–30s' : '<10s',
      sessions: item.sessions,
    })),
    popularHours: current.popularHours || [],
    journeys: (current.journeys || []).map((item) => ({ steps: item._id || [], sessions: item.sessions })),
    retention: current.retention || [],
    funnel,
    products: products || [],
    searches: searches || [],
    clicks: clicks || [],
    bannerPerformance: bannerPerformance || [],
    vitals: vitals || [],
    apiHealth: { requests: rounded(apiRequests, 0), failures: apiErrors, failureRate: apiFailureRate },
    errors: errors || [],
    scentFinder: scentFinder || [],
    wishlistAdds: wishlistAdds || [],
    newsletter: newsletter?.[0] || { signups: 0, uniqueVisitors: 0 },
    repeatPurchases: (() => {
      const row = repeatPurchaseRows?.[0] || {};
      const purchasers = number(row.purchasers);
      const repeat = number(row.repeatPurchasers);
      return { purchasers, repeatPurchasers: repeat, repeatPurchaseRate: pct(repeat, purchasers), orderEvents: number(row.orderEvents) };
    })(),
    buyingHours: buyingHours || [],
    pageEngagement: pageEngagement || [],
    buyingDays: (buyingDays || []).map((item) => ({ ...item, dayName: ['','Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][Number(item.day)] || 'Unknown' })),
    affiliates: (affiliates || []).map((item) => ({ ...item, conversionRate: pct(item.purchases, item.sessions) })),
    wishlistAdds: wishlistAdds || [],
    coupons: coupons || [],
    citySales: citySales || [],
    bundles,
    campaigns: campaignRows,
    campaignRevenue: number(currentSales.revenue),
    previousCampaignRevenue: number(previousSales.revenue),
    salesChange,
    trafficChange,
    latestSevenSessions: latestSeven,
    previousSevenSessions: previousSeven,
    demandTrend: { viewsInPeriod: productViews7, direction: number(prevSummary.productViewSessions) > 0 ? (number(summary.productViewSessions) > number(prevSummary.productViewSessions) * 1.1 ? 'rising' : number(summary.productViewSessions) < number(prevSummary.productViewSessions) * 0.9 ? 'falling' : 'steady') : 'not_enough_data' },
    availability: {
      checks: number(availabilityRow.checks), passed: number(availabilityRow.passed),
      uptimePercent, averageResponseMs: rounded(availabilityRow.averageResponseMs || 0, 0),
      lastCheckAt: availabilityRow.lastCheckAt || null,
    },
    alerts,
    reports: { weekly, monthly },
    businessSummary: summaryText,
    previous: { sessions: previousSessions, purchaseRevenue: number(previousSales.revenue) },
    hasEnoughData: sessions > 0,
  };
}

async function getAnalyticsInsights(days = 30, now = new Date()) {
  const safeDays = Math.min(90, Math.max(7, Number(days) || 30));
  const liveNow = Math.abs(Date.now() - now.getTime()) < 30000;
  const key = String(safeDays);
  const cached = liveNow ? insightsCache.get(key) : null;
  if (cached && cached.expiresAt > Date.now()) return cached.data;
  const result = await buildAnalyticsInsights(safeDays, now);
  if (liveNow) {
    insightsCache.set(key, { data: result, expiresAt: Date.now() + INSIGHTS_CACHE_TTL_MS });
    if (insightsCache.size > 4) {
      const oldest = insightsCache.keys().next().value;
      if (oldest !== undefined) insightsCache.delete(oldest);
    }
  }
  return result;
}

module.exports = {
  recordEvent, recordEvents, recordPageView, getTrafficSources, getAnalyticsInsights, sourceIdentity, deviceDetails,
};