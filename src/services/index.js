import { api } from './api';
export { api, ApiError } from './api';

export const aiConciergeApi = {
  chat: (body) => api('/ai/chat', { method: 'POST', body }),
};

export const authApi = {
  login: (email, password, deviceId, turnstileToken) => api('/auth/login', { method: 'POST', body: { email, password, deviceId, turnstileToken } }),
  verifyLoginOtp: (email, challengeId, otp, deviceId, turnstileToken) => api('/auth/login/2fa/verify', { method: 'POST', body: { email, challengeId, otp, deviceId, turnstileToken } }),
  logout: () => api('/auth/logout', { method: 'POST' }),
  logoutAll: () => api('/auth/logout-all', { method: 'POST' }),
  me: () => api('/auth/me'),
  changePassword: (currentPassword, newPassword) => api('/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
  updateProfile: (body) => api('/auth/profile', { method: 'PATCH', body }),
  sessions: () => api('/auth/sessions'),
  updateProfile: (body) => api('/auth/profile', { method: 'PATCH', body }),
  revokeSession: (id) => api(`/auth/sessions/${id}`, { method: 'DELETE' }),
};

export const productsApi = {
  // storefront
  list: (query) => api('/products', { query }),
  featured: () => api('/products/featured'),
  bySlug: (slug) => api(`/products/${slug}`),
  // admin
  adminList: (query) => api('/products/admin/list', { query }),
  categories: () => api('/products/admin/categories'),
  adminTrash: (query) => api('/products/admin/trash', { query }),
  adminGet: (id) => api(`/products/admin/${id}`),
  create: (body) => api('/products/admin', { method: 'POST', body }),
  update: (id, body) => api(`/products/admin/${id}`, { method: 'PATCH', body }),
  addVariant: (id, body) => api(`/products/admin/${id}/variants`, { method: 'POST', body }),
  updateVariant: (id, variantId, body) => api(`/products/admin/${id}/variants/${variantId}`, { method: 'PATCH', body }), // price changes need confirmPassword
  remove: (id, confirmPassword) => api(`/products/admin/${id}`, { method: 'DELETE', body: { confirmPassword } }),
  restore: (id) => api(`/products/admin/${id}/restore`, { method: 'POST' }),
  removeVariant: (id, variantId, confirmPassword) => api(`/products/admin/${id}/variants/${variantId}`, { method: 'DELETE', body: { confirmPassword } }),
};

export const inventoryApi = {
  list: (query) => api('/inventory', { query }),
  history: (query) => api('/inventory/history', { query }),
  adjust: (body) => api('/inventory/adjust', { method: 'POST', body }), // { variantId, type, quantity, reason, confirmPassword }
  summary: () => api('/inventory/summary'),
  setThreshold: (variantId, lowStockThreshold) => api(`/inventory/${variantId}/threshold`, { method: 'PATCH', body: { lowStockThreshold } }),
};

export const purchaseRewardApi = {
  requestActivation: (body) => api('/privilege/activate/request', { method: 'POST', body }),
  verifyActivation: (body) => api('/privilege/activate/verify', { method: 'POST', body }),
  adminSummary: () => api('/privilege/admin/summary'),
  adminList: (query) => api('/privilege/admin/list', { query }),
  adminIssue: (orderNumber) => api('/privilege/admin/issue', { method: 'POST', body: { orderNumber } }),
  adminRevoke: (id, reason) => api('/privilege/admin/' + id + '/revoke', { method: 'POST', body: { reason } }),
};

export const ordersApi = {
  checkout: (body, idempotencyKey) => api('/orders', { method: 'POST', body, idempotencyKey, retryable: Boolean(idempotencyKey) }),
  track: (orderNumber, phone) => api(`/orders/track/${orderNumber}`, { query: { phone } }),
  adminList: (query) => api('/orders/admin/list', { query }),
  adminGet: (id) => api(`/orders/admin/${id}`),
  setStatus: (id, status, note) => api(`/orders/admin/${id}/status`, { method: 'PATCH', body: { status, note } }),
  addNote: (id, text) => api(`/orders/admin/${id}/notes`, { method: 'POST', body: { text } }),
  setPayment: (id, paymentStatus, reference) => api(`/orders/admin/${id}/payment`, { method: 'PATCH', body: { paymentStatus, reference } }),
};

export const analyticsApi = {
  dashboard: () => api('/analytics/dashboard', { cacheTtl: 5000 }), // -> { dashboard: { kpis, revenueSeries, recentOrders, topProducts, lowStock } }
  sources: (query = { days: 30 }) => api('/analytics/sources', { query, cacheTtl: 60000 }), // -> { traffic: { totalViews, uniqueSessions, sources, daily } }
  traffic: (days = 30) => api('/analytics/sources', { query: { days }, cacheTtl: 60000 }), // -> { traffic: { visits, pageViews, sources, daily, landingPages } }
  insights: (days = 30) => api('/analytics/insights', { query: { days }, cacheTtl: 30000 }),
  security: () => api('/analytics/security'), // -> { security: { activeSessions, lockedAccounts, failedAccounts, recentSessions } }
};


export const employeeOpsApi = {
  catalog: () => api('/agent-operations/catalog'),
  stock: (query) => api('/agent-operations/stock', { query }),
  stockMovements: (query) => api('/agent-operations/stock/movements', { query }),
  reconcileStock: (body) => api('/agent-operations/stock/reconcile', { method: 'POST', body }),
  stockRequests: (query) => api('/agent-operations/stock-requests', { query }),
  requestStock: (body) => api('/agent-operations/stock-requests', { method: 'POST', body }),
  reviewStockRequest: (id, body) => api(`/agent-operations/stock-requests/${id}/review`, { method: 'PATCH', body }),
  sales: (query) => api('/agent-operations/sales', { query }),
  createSale: (body) => api('/agent-operations/sales', { method: 'POST', body }),
  monthlyReport: (query) => api('/agent-operations/reports/monthly', { query }),
  employees: () => api('/agent-operations/directory'),
  transfers: (query) => api('/agent-operations/transfers', { query }),
  createTransfer: (body) => api('/agent-operations/transfers', { method: 'POST', body }),
  decideTransfer: (id, body) => api(`/agent-operations/transfers/${id}/decision`, { method: 'PATCH', body }),
  receiveTransfer: (id, body) => api(`/agent-operations/transfers/${id}/receive`, { method: 'PATCH', body }),
  franchises: (query) => api('/agent-operations/franchises', { query }),
  createFranchise: (body) => api('/agent-operations/franchises', { method: 'POST', body }),
  franchiseSupplies: (query) => api('/agent-operations/franchise-supplies', { query }),
  createFranchiseSupply: (body) => api('/agent-operations/franchise-supplies', { method: 'POST', body }),
  addFranchisePayment: (id, body) => api(`/agent-operations/franchise-supplies/${id}/payments`, { method: 'POST', body }),
  rooms: () => api('/agent-operations/team/rooms'),
  teamDirectory: () => api('/agent-operations/team/directory'),
  createRoom: (body) => api('/agent-operations/team/rooms', { method: 'POST', body }),
  addRoomMembers: (id, body) => api(`/agent-operations/team/rooms/${id}/members`, { method: 'POST', body }),
  messages: (id, query) => api(`/agent-operations/team/rooms/${id}/messages`, { query }),
  postMessage: (id, body) => api(`/agent-operations/team/rooms/${id}/messages`, { method: 'POST', body }),
  messageInfo: (id) => api(`/agent-operations/team/messages/${id}/info`),
  updateMessage: (id, body) => api(`/agent-operations/team/messages/${id}`, { method: 'PATCH', body }),
  deleteMessage: (id, scope) => api(`/agent-operations/team/messages/${id}`, { method: 'DELETE', body: { scope } }),
  pinMessage: (id, pinned) => api(`/agent-operations/team/messages/${id}/pin`, { method: 'PATCH', body: { pinned } }),
  closedPeriods: () => api('/agent-operations/periods'),
  closePeriod: (period, body) => api(`/agent-operations/periods/${period}/close`, { method: 'POST', body }),
};

export const employeePayrollApi = {
  overview: () => api('/employee-payroll/overview'),
  payments: (period) => api('/employee-payroll/payments', { query: period ? { period } : {} }),
  createSalaryRule: (body) => api('/employee-payroll/rules', { method: 'POST', body }),
  generateRun: (period, body) => api(`/employee-payroll/runs/${period}/generate`, { method: 'POST', body }),
  updateAdjustment: (period, staffId, body) => api(`/employee-payroll/runs/${period}/items/${staffId}`, { method: 'PATCH', body }),
  approveRun: (period, body) => api(`/employee-payroll/runs/${period}/approve`, { method: 'POST', body }),
  recordPayment: (period, body) => api(`/employee-payroll/runs/${period}/payments`, { method: 'POST', body }),
};

export const employeeAttendanceApi = {
  attendance: (query) => api('/employee-attendance/attendance', { query }),
  checkIn: () => api('/employee-attendance/attendance/check-in', { method: 'POST', body: {} }),
  checkOut: () => api('/employee-attendance/attendance/check-out', { method: 'POST', body: {} }),
  recordAttendance: (body) => api('/employee-attendance/attendance/records', { method: 'POST', body }),
  leaves: (query) => api('/employee-attendance/leave', { query }),
  requestLeave: (body) => api('/employee-attendance/leave', { method: 'POST', body }),
  reviewLeave: (id, body) => api(`/employee-attendance/leave/${id}/review`, { method: 'PATCH', body }),
  cancelLeave: (id) => api(`/employee-attendance/leave/${id}/cancel`, { method: 'POST', body: {} }),
  balances: (query) => api('/employee-attendance/leave/balances', { query }),
  saveBalance: (body) => api('/employee-attendance/leave/balances', { method: 'PUT', body }),
  holidays: (query) => api('/employee-attendance/holidays', { query }),
  createHoliday: (body) => api('/employee-attendance/holidays', { method: 'POST', body }),
  updateHoliday: (id, body) => api(`/employee-attendance/holidays/${id}`, { method: 'PATCH', body }),
  shifts: (query) => api('/employee-attendance/shifts', { query }),
  createShift: (body) => api('/employee-attendance/shifts', { method: 'POST', body }),
  assignShift: (body) => api('/employee-attendance/shifts/assign', { method: 'POST', body }),
  endShiftAssignment: (id, body) => api(`/employee-attendance/shifts/assignments/${id}`, { method: 'PATCH', body }),
};

export const agentCommissionsApi = {
  rules: () => api('/agent-commissions/rules'),
  createRule: (body) => api('/agent-commissions/rules', { method: 'POST', body }),
  updateRule: (id, body) => api(`/agent-commissions/rules/${id}`, { method: 'PATCH', body }),
  ledger: (query) => api('/agent-commissions/ledger', { query }),
  settlements: (query) => api('/agent-commissions/settlements', { query }),
  settle: (body) => api('/agent-commissions/settlements', { method: 'POST', body }),
};

// ---- Phase 4: team & access (all writes need confirmPassword) ----
export const staffApi = {
  list: (query) => api('/staff', { query }),
  get: (id) => api(`/staff/${id}`),
  assignableRoles: () => api('/staff/assignable-roles'),
  create: (body) => api('/staff', { method: 'POST', body }),
  update: (id, body) => api(`/staff/${id}`, { method: 'PATCH', body }),
  resetPassword: (id, confirmPassword, password) => api(`/staff/${id}/reset-password`, { method: 'POST', body: { confirmPassword, password } }),
  remove: (id, confirmPassword) => api(`/staff/${id}`, { method: 'DELETE', body: { confirmPassword } }),
  addOverride: (id, body) => api(`/staff/${id}/overrides`, { method: 'POST', body }),
  removeOverride: (id, overrideId, confirmPassword) => api(`/staff/${id}/overrides/${overrideId}`, { method: 'DELETE', body: { confirmPassword } }),
  sessions: (id) => api(`/staff/${id}/sessions`),
  revokeSessions: (id, confirmPassword) => api(`/staff/${id}/sessions`, { method: 'DELETE', body: { confirmPassword } }),
};
export const rolesApi = {
  list: () => api('/roles'),
  create: (body) => api('/roles', { method: 'POST', body }),
  update: (id, body) => api(`/roles/${id}`, { method: 'PATCH', body }),
  remove: (id, confirmPassword) => api(`/roles/${id}`, { method: 'DELETE', body: { confirmPassword } }),
};
export const permissionsApi = {
  catalog: () => api('/permissions/catalog'),
  history: (query) => api('/permissions/history', { query }),
};
export const financeApi = { // staff. summary(query {period, from?, to?}) -> { range, revenue, refunds, cogs|null, grossProfit|null, expenses:{total,byCategory}, netProfit|null, margin|null, missingCost, hidden }
  summary: (query) => api('/finance/admin/summary', { query }),
  expenses: (query) => api('/finance/admin/expenses', { query }),           // { category?, from?, to?, page, limit } -> { expenses, total, pagination }
  createExpense: (body) => api('/finance/admin/expenses', { method: 'POST', body }), // { category, amount, date: 'YYYY-MM-DD', description? }
  updateExpense: (id, body) => api(`/finance/admin/expenses/${id}`, { method: 'PATCH', body }),
  deleteExpense: (id) => api(`/finance/admin/expenses/${id}`, { method: 'DELETE' }),
};
export const growthApi = {
  me: () => api('/growth/me'),
  dashboard: () => api('/growth/admin/dashboard'),
  createPartner: (body) => api('/growth/admin/partners', { method: 'POST', body }),
  updatePartner: (id, body) => api(`/growth/admin/partners/${id}`, { method: 'PATCH', body }),
};
export const accountantApi = {
  report: (query) => api('/accountant/admin/report', { query }),
  createEntry: (body) => api('/accountant/admin/entries', { method: 'POST', body }),
};
export const notificationsApi = { // staff bell. list -> { notifications:[{id,type,title,body,link,createdAt,read}], unread }
  list: () => api('/notifications/admin'),
  markRead: (id) => api(`/notifications/admin/${id}/read`, { method: 'POST' }),
  readAll: () => api('/notifications/admin/read-all', { method: 'POST' }),
};
export const reviewsApi = { // public list: { summary:{avg,count,breakdown}, reviews, pagination }; mine -> { canReview, review|null }; staff: adminList -> { reviews, counts, pagination }
  list: (slug, query) => api(`/reviews/product/${slug}`, { query }),
  mine: (slug) => api(`/reviews/mine/${slug}`),
  save: (slug, body) => api(`/reviews/mine/${slug}`, { method: 'PUT', body }),       // body { rating 1-5, title?, text? } -> goes to Pending
  remove: (slug) => api(`/reviews/mine/${slug}`, { method: 'DELETE' }),
  adminList: (query) => api('/reviews/admin', { query }),                           // query { status, q, page, limit }
  setStatus: (id, status) => api(`/reviews/admin/${id}/status`, { method: 'PATCH', body: { status } }), // Approved | Featured | Rejected
};
export const customersApi = { // staff. list query { q, segment, page, limit } -> { customers, counts, pagination }; get -> { customer, orders, hidden }; update body { segment?, notes? }
  list: (query) => api('/customers/admin', { query }),
  leads: (query) => api('/customers/admin/leads', { query }),
  get: (id) => api(`/customers/admin/${id}`),
  update: (id, body) => api(`/customers/admin/${id}`, { method: 'PATCH', body }),
};

export const emailMarketingApi = {
  subscribe: (body) => api('/email-marketing/subscribe', { method: 'POST', body }),
  summary: () => api('/email-marketing/admin/summary'),
  contacts: (query) => api('/email-marketing/admin/contacts', { query }),
  exportContacts: () => api('/email-marketing/admin/contacts/export'),
  campaigns: () => api('/email-marketing/admin/campaigns'),
  createCampaign: (body) => api('/email-marketing/admin/campaigns', { method: 'POST', body }),
  startCampaign: (id) => api(`/email-marketing/admin/campaigns/${id}/start`, { method: 'POST', body: {} }),
  processNext: (id) => api(`/email-marketing/admin/campaigns/${id}/process`, { method: 'POST', body: {} }),
  getCampaign: (id) => api(`/email-marketing/admin/campaigns/${id}`),
};
export const whatsappMarketingApi = {
  summary: () => api('/whatsapp-marketing/admin/summary'),
  campaigns: () => api('/whatsapp-marketing/admin/campaigns'),
  getCampaign: (id) => api(`/whatsapp-marketing/admin/campaigns/${id}`),
  createCampaign: (body) => api('/whatsapp-marketing/admin/campaigns', { method: 'POST', body }),
  startCampaign: (id) => api(`/whatsapp-marketing/admin/campaigns/${id}/start`, { method: 'POST', body: {} }),
  processBatch: (id) => api(`/whatsapp-marketing/admin/campaigns/${id}/process`, { method: 'POST', body: {} }),
};
export const shippingApi = { // Phase 9 (admin). admin() -> { couriers, rates, shipments }; create/update shipment -> { shipment, orderSync: { changed, message } }
  admin: () => api('/shipping/admin'),
  createCourier: (body) => api('/shipping/admin/couriers', { method: 'POST', body }),
  updateCourier: (id, body) => api(`/shipping/admin/couriers/${id}`, { method: 'PATCH', body }),
  createRate: (body) => api('/shipping/admin/rates', { method: 'POST', body }), // body: { zoneName, cities[], method, baseRate, freeAbove|null, estDays }
  updateRate: (id, body) => api(`/shipping/admin/rates/${id}`, { method: 'PATCH', body }),
  createShipment: (orderId, body) => api(`/shipping/admin/orders/${orderId}/shipment`, { method: 'POST', body }), // body: { courierId, trackingNumber, status, note }
  updateShipment: (id, body) => api(`/shipping/admin/shipments/${id}`, { method: 'PATCH', body }),
};
export const couponsApi = { // Phase 8: marketing (admin). list query: { q, status, trash, page, limit } -> { coupons, pagination }
  list: (query) => api('/coupons/admin', { query }),
  get: (id) => api(`/coupons/admin/${id}`),
  create: (body) => api('/coupons/admin', { method: 'POST', body }),
  update: (id, body) => api(`/coupons/admin/${id}`, { method: 'PATCH', body }),
  setActive: (id, isActive) => api(`/coupons/admin/${id}/active`, { method: 'PATCH', body: { isActive } }),
  remove: (id) => api(`/coupons/admin/${id}`, { method: 'DELETE' }),
  restore: (id) => api(`/coupons/admin/${id}/restore`, { method: 'POST' }),
};
// CMS admin: resource = 'banners' | 'faqs' | 'announcements'. list -> { items }, create/update/setActive -> { item }.
// Keep CMS updates visible quickly across page reloads and tabs; repeat reads are still coalesced briefly.
export const cmsPublicApi = { content: () => api('/cms/public', { cacheTtl: 1000 }) };

export const cmsApi = (resource) => ({
  list: () => api(`/cms/${resource}`),
  create: (body) => api(`/cms/${resource}`, { method: 'POST', body }),
  update: (id, body) => api(`/cms/${resource}/${id}`, { method: 'PATCH', body }),
  setActive: (id, isActive) => api(`/cms/${resource}/${id}/active`, { method: 'PATCH', body: { isActive } }),
  remove: (id) => api(`/cms/${resource}/${id}`, { method: 'DELETE' }),
});
export const auditApi = { list: (query) => api('/audit', { query }) };

// ---- Storefront customer accounts (separate cookie from staff) ----
export const accountApi = {
  oauthProviders: () => api('/account/oauth/providers'),
  register: (body) => api('/account/register', { method: 'POST', body }),
  login: (identifier, password) => api('/account/login', { method: 'POST', body: { identifier, password } }),
  logout: () => api('/account/logout', { method: 'POST' }),
  me: () => api('/account/me'),
  updateProfile: (body) => api('/account/me', { method: 'PATCH', body }),
  changePassword: (currentPassword, newPassword) => api('/account/change-password', { method: 'POST', body: { currentPassword, newPassword } }),
  forgotPassword: (email) => api('/account/forgot-password', { method: 'POST', body: { email } }),
  verifyForgotPassword: (email, otp) => api('/account/forgot-password/verify', { method: 'POST', body: { email, otp } }),
  resetPassword: (resetToken, newPassword) => api('/account/reset-password', { method: 'POST', body: { resetToken, newPassword } }),
  captureOfferLead: (body) => api('/account/offer-lead', { method: 'POST', body }),
  // Phase 6
  orders: (query) => api('/account/orders', { query }),
  order: (orderNumber) => api(`/account/orders/${encodeURIComponent(orderNumber)}`),
  cancelOrder: (orderNumber) => api(`/account/orders/${encodeURIComponent(orderNumber)}/cancel`, { method: 'POST' }),
  addresses: () => api('/account/addresses'),
  addAddress: (body) => api('/account/addresses', { method: 'POST', body }),
  updateAddress: (id, body) => api(`/account/addresses/${id}`, { method: 'PATCH', body }),
  removeAddress: (id) => api(`/account/addresses/${id}`, { method: 'DELETE' }),
};

// ---- Phase 6: shopping ----
export const cartApi = {
  quote: (body) => api('/cart/quote', { method: 'POST', body, retryable: true }),      // { items:[{variantId,quantity}], couponCode? } -> priced lines (guest or shopper)
  get: () => api('/cart'),
  save: (body) => api('/cart', { method: 'PUT', body, retryable: true }),
  merge: (body) => api('/cart/merge', { method: 'POST', body }),
};
export const wishlistApi = {
  list: () => api('/wishlist'),
  add: (productId) => api(`/wishlist/${productId}`, { method: 'PUT' }),
  remove: (productId) => api(`/wishlist/${productId}`, { method: 'DELETE' }),
};

// ---- Phase 5: catalog & inventory ----
// type: 'categories' | 'collections' | 'brands' | 'fragrance-families'
export const taxonomyApi = (type) => ({
  list: (query) => api(`/taxonomy/${type}`, { query }),
  create: (body) => api(`/taxonomy/${type}`, { method: 'POST', body }),
  update: (id, body) => api(`/taxonomy/${type}/${id}`, { method: 'PATCH', body }),
  remove: (id) => api(`/taxonomy/${type}/${id}`, { method: 'DELETE' }),
});
export const publicTaxonomyApi = { list: (type) => api(`/taxonomy/public/${type}`) };
export const suppliersApi = {
  list: (query) => api('/suppliers', { query }),
  create: (body) => api('/suppliers', { method: 'POST', body }),
  update: (id, body) => api(`/suppliers/${id}`, { method: 'PATCH', body }),
  remove: (id) => api(`/suppliers/${id}`, { method: 'DELETE' }),
};
export const purchaseOrdersApi = {
  list: (query) => api('/purchase-orders', { query }),
  get: (id) => api(`/purchase-orders/${id}`),
  create: (body) => api('/purchase-orders', { method: 'POST', body }),
  update: (id, body) => api(`/purchase-orders/${id}`, { method: 'PATCH', body }),
  markOrdered: (id) => api(`/purchase-orders/${id}/order`, { method: 'POST' }),
  receive: (id, items, confirmPassword) => api(`/purchase-orders/${id}/receive`, { method: 'POST', body: { items, confirmPassword } }),
  cancel: (id) => api(`/purchase-orders/${id}/cancel`, { method: 'POST' }),
};

// ---- Phase 7: returns & refunds ----
// staff (module `returns`; refund needs `refunds.refund` + confirmPassword)
export const returnsApi = {
  list: (query) => api('/returns/admin/list', { query }),
  get: (id) => api(`/returns/admin/${id}`),
  eligibility: (orderNumber) => api(`/returns/admin/eligibility/${encodeURIComponent(orderNumber)}`),
  create: (body) => api('/returns/admin', { method: 'POST', body }),                       // { orderNumber, items:[{orderItemId,quantity}], reason, details? }
  setStatus: (id, body) => api(`/returns/admin/${id}/status`, { method: 'PATCH', body }),  // { status: Approved|Rejected|Received, note?, condition? }
  refund: (id, body) => api(`/returns/admin/${id}/refund`, { method: 'POST', body }),      // { amount, method, reference?, reason, confirmPassword }
};
// signed-in shopper (own returns only)
export const myReturnsApi = {
  list: (query) => api('/returns/mine', { query }),
  get: (returnNumber) => api(`/returns/mine/${returnNumber}`),
  eligibility: (orderNumber) => api(`/returns/mine/eligibility/${orderNumber}`),
  create: (body) => api('/returns/mine', { method: 'POST', body }),
  cancel: (returnNumber) => api(`/returns/mine/${returnNumber}/cancel`, { method: 'POST' }),
};

// ---- picture upload (staff with products.manageImages) ----
export const mediaApi = {
  upload: (body) => api('/media/admin', { method: 'POST', body }),
  uploadProfile: (body) => api('/media/profile', { method: 'POST', body }), // { filename?, contentType, data(base64) } -> { url, size }
  startVideoUpload: (body) => api('/media/videos/uploads', { method: 'POST', body }),
  uploadVideoChunk: (uploadId, index, data) => api(`/media/videos/uploads/${uploadId}/chunks/${index}`, { method: 'POST', body: { data } }),
  completeVideoUpload: (uploadId) => api(`/media/videos/uploads/${uploadId}/complete`, { method: 'POST', body: {} }),
};

// ---- backup (owner only; every call needs the password) ----
export const backupApi = {
  overview: (confirmPassword) => api('/backup/admin/overview', { method: 'POST', body: { confirmPassword } }),                              // { collections:[{name,count}], pictures }
  data: (confirmPassword, name, after) => api('/backup/admin/data', { method: 'POST', body: { confirmPassword, name, after, limit: 100 } }),     // { rows, next }
  pictures: (confirmPassword, after) => api('/backup/admin/pictures', { method: 'POST', body: { confirmPassword, after, limit: 100 } }),     // { rows, next }
};

// ---- store settings & public shop content ----
export const settingsApi = {
  public: () => api('/settings/public'),                                           // anyone: { store, bank|null, shipping, returns }
  get: () => api('/settings/admin'),                                               // staff: { settings: { store, bank, shipping, returns } }
  save: (key, body) => api(`/settings/admin/${key}`, { method: 'PUT', body }),      // key: store|bank|shipping|returns; body + confirmPassword
};
export const shopContentApi = { get: () => api('/cms/public') };                   // { banners, faqs, announcement }
