import { lazy, Suspense, useEffect, useState } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import RequireAuth from './auth/RequireAuth';
import LoginPage from './auth/LoginPage';
import ChangePasswordPage from './auth/ChangePasswordPage';
const AdminLayout = lazy(() => import('../admin/components/AdminLayout'));
const Dashboard = lazy(() => import('../admin/dashboard/Dashboard'));
const AnalyticsPage = lazy(() => import('../admin/dashboard/AnalyticsPage'));
const CouponsList = lazy(() => import('../admin/coupons/CouponsList'));
const PrivilegeRewardsPage = lazy(() => import('../admin/marketing/PrivilegeRewardsPage'));
const CmsPage = lazy(() => import('../admin/cms/CmsPage'));
const ProductsList = lazy(() => import('../admin/products/ProductsList'));
const InventoryList = lazy(() => import('../admin/inventory/InventoryList'));
const OrdersList = lazy(() => import('../admin/orders/OrdersList'));
const CatalogPage = lazy(() => import('../admin/catalog/CatalogPage'));
const ReturnsList = lazy(() => import('../admin/returns/ReturnsList'));
const ShippingPage = lazy(() => import('../admin/shipping/ShippingPage'));
const CustomersList = lazy(() => import('../admin/customers/CustomersList'));
const EmailMarketingPage = lazy(() => import('../admin/email-marketing/EmailMarketingPage'));
const WhatsAppMarketingPage = lazy(() => import('../admin/whatsapp-marketing/WhatsAppMarketingPage'));
const ReviewsList = lazy(() => import('../admin/reviews/ReviewsList'));
const FinancePage = lazy(() => import('../admin/finance/FinancePage'));
const GrowthPage = lazy(() => import('../admin/growth/GrowthPage'));
const VirtualAccountantPage = lazy(() => import('../admin/accountant/VirtualAccountantPage'));
const BackupPage = lazy(() => import('../admin/backup/BackupPage'));
const StoragePage = lazy(() => import('../admin/storage/StoragePage'));
const SettingsPage = lazy(() => import('../admin/settings/SettingsPage'));
const StaffPage = lazy(() => import('../admin/staff/StaffPage'));
const StaffManagementPage = lazy(() => import('../admin/agent-operations/StaffManagementPage'));
const AgentOperationsPage = lazy(() => import('../admin/agent-operations/AgentOperationsPage'));
const AgentProfitSettingsPage = lazy(() => import('../admin/agent-operations/AgentProfitSettingsPage'));
const AgentStockRequestsPage = lazy(() => import('../admin/agent-operations/AgentStockRequestsPage'));
const InfluencerRequestsPage = lazy(() => import('../admin/growth/InfluencerRequestsPage'));
const MyAccountPage = lazy(() => import('../admin/account/MyAccountPage'));
import RequireCustomer from './customer/RequireCustomer';
const CustomerLoginPage = lazy(() => import('./customer/CustomerLoginPage'));
const RegisterPage = lazy(() => import('./customer/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('./customer/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('./customer/ResetPasswordPage'));
import ShopLayout from './shop/ShopLayout';
import SeoController from './shop/SeoController';
import { trackStorefrontPageView, sendAnalyticsEvent, trackStorefrontEngagement } from './shop/trafficTracking';

function AdminAuthScope() {
  return <AuthProvider><Outlet /></AuthProvider>;
}
const HomePage = lazy(() => import('./shop/pages/HomePage'));
const ShopPage = lazy(() => import('./shop/pages/ShopPage'));
const ProductPage = lazy(() => import('./shop/pages/ProductPage'));
const CartPage = lazy(() => import('./shop/pages/CartPage'));
const CheckoutPage = lazy(() => import('./shop/pages/CheckoutPage'));
const OrderSuccessPage = lazy(() => import('./shop/pages/OrderSuccessPage'));
const TrackOrderPage = lazy(() => import('./shop/pages/TrackOrderPage'));
const PrivilegePage = lazy(() => import('./shop/pages/PrivilegePage'));
const ContactPage = lazy(() => import('./shop/pages/ContactPage'));
const AboutPage = lazy(() => import('./shop/pages/AboutPage'));
const JournalPage = lazy(() => import('./shop/pages/JournalPage'));
const JournalArticlePage = lazy(() => import('./shop/pages/JournalArticlePage'));
const GiftingPage = lazy(() => import('./shop/pages/GiftingPage'));
const PrivacyPolicyPage = lazy(() => import('./shop/pages/PrivacyPolicyPage'));
const DataDeletionPage = lazy(() => import('./shop/pages/DataDeletionPage'));
const TermsOfServicePage = lazy(() => import('./shop/pages/TermsOfServicePage'));
const ManagedCmsPage = lazy(() => import('./shop/AfsanaSignatureHome').then((m) => ({ default: m.ManagedCmsPage })));
const ScentFinderPage = lazy(() => import('./shop/AfsanaSignatureHome').then((m) => ({ default: m.ScentFinderPage })));
const WishlistPage = lazy(() => import('./shop/account/WishlistPage'));
const AccountPage = lazy(() => import('./shop/account/AccountPage'));
const OrderDetailPage = lazy(() => import('./shop/account/OrderDetailPage'));

const page = (permission, el) => (
  <RequireAuth permission={permission}><AdminLayout>{el}</AdminLayout></RequireAuth>
);
const mine = (el) => <RequireCustomer>{el}</RequireCustomer>;

function AfsanaLoader({ suspense = false }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    // A Suspense fallback must remain visible until its lazy page actually loads.
    if (suspense) return undefined;
    const timer = window.setTimeout(() => setVisible(false), 300);
    return () => window.clearTimeout(timer);
  }, [suspense]);
  if (!visible) return null;
  return (
    <div className="afsana-page-loader" role="status" aria-label="Loading Afsana">
      <div className="afsana-loader-glow afsana-loader-glow-one" />
      <div className="afsana-loader-glow afsana-loader-glow-two" />
      <div className="afsana-loader-content">
        <div className="afsana-loader-mark">
          <span>AFSANA</span>
          <i />
          <small>THE ART OF SCENT</small>
        </div>
        <div className="afsana-loader-ring"><span /></div>
        <p>Composing your experience</p>
      </div>
    </div>
  );
}

function TrafficTracker() {
  const location = useLocation();

  useEffect(() => {
    const isAdmin = location.pathname === '/admin' || location.pathname.startsWith('/admin/');
    const isPreview = new URLSearchParams(location.search).get('afsanaPreview') === '1';
    if (isAdmin || isPreview) return undefined;

    let idleId = null;
    let timerId = null;
    let heartbeatId = null;
    let cancelled = false;
    let lastActiveAt = Date.now();
    const pageStartedAt = performance.now();
    let apiRequestCount = 0;
    let lcp = 0;
    let cls = 0;
    const interactionDurations = new Map();
    let clsSessionValue = 0;
    let clsSessionStart = -1;
    let clsLastShift = -1;
    const observers = [];
    let flushed = false;

    const track = () => {
      if (cancelled) return;
      const route = location.pathname;
      const fixedRoutes = new Set(['/','/shop','/discover','/journal','/about','/gifting','/contact','/cart','/checkout','/track','/privacy-policy','/data-deletion','/terms-of-service','/privilege','/login','/register','/forgot-password','/reset-password','/wishlist','/account']);
      const dynamicRoute = /^\/(?:product|journal|order-success|account\/orders)\/[^/]+\/?$/.test(route);
      if (fixedRoutes.has(route) || dynamicRoute) trackStorefrontPageView(route, location.search);
      else sendAnalyticsEvent('not_found', { errorType: '404', errorMessage: 'Storefront route not found.' });
      const nav = performance.getEntriesByType?.('navigation')?.[0];
      if (nav && nav.responseStart >= nav.requestStart) {
        sendAnalyticsEvent('page_performance', { metric: 'TTFB', value: Math.round(nav.responseStart - nav.requestStart) });
      }
      if (nav && nav.loadEventEnd > 0) sendAnalyticsEvent('page_performance', { metric: 'LOAD', value: Math.round(nav.loadEventEnd) });
      const fcp = performance.getEntriesByName?.('first-contentful-paint')?.[0];
      if (fcp) sendAnalyticsEvent('page_performance', { metric: 'FCP', value: Math.round(fcp.startTime) });
    };
    const observe = (callback, options) => {
      if (typeof PerformanceObserver === 'undefined') return;
      try {
        const observer = new PerformanceObserver((list) => callback(list.getEntries()));
        observer.observe(options);
        observers.push(observer);
      } catch { /* a metric unsupported by this browser is simply omitted */ }
    };
    const flushVitals = () => {
      if (flushed) return;
      flushed = true;
      if (lcp > 0) sendAnalyticsEvent('page_performance', { metric: 'LCP', value: Math.round(lcp) });
      if (cls > 0) sendAnalyticsEvent('page_performance', { metric: 'CLS', value: Math.round(cls * 1000) / 1000 });
      const interactions = [...interactionDurations.values()].sort((a,b)=>a-b);
      if (interactions.length) {
        const p98Index = Math.min(interactions.length - 1, Math.max(0, Math.ceil(interactions.length * 0.98) - 1));
        sendAnalyticsEvent('page_performance', { metric: 'INP', value: Math.round(interactions[p98Index]) });
      }
      sendAnalyticsEvent('page_performance', { metric: 'API_TOTAL', value: apiRequestCount });
      observers.forEach((observer) => observer.disconnect());
    };

    observe((entries) => entries.forEach((entry) => { lcp = Math.max(lcp, entry.startTime || 0); }), { type: 'largest-contentful-paint', buffered: true });
    observe((entries) => entries.forEach((entry) => {
      if (entry.hadRecentInput) return;
      const withinWindow = clsSessionStart >= 0 && entry.startTime - clsLastShift < 1000 && entry.startTime - clsSessionStart < 5000;
      if (!withinWindow) { clsSessionValue = 0; clsSessionStart = entry.startTime; }
      clsSessionValue += Number(entry.value) || 0;
      cls = Math.max(cls, clsSessionValue);
      clsLastShift = entry.startTime;
    }), { type: 'layout-shift', buffered: true });
    observe((entries) => entries.forEach((entry) => {
      if (!entry.interactionId) return;
      const id = entry.interactionId;
      interactionDurations.set(id, Math.max(interactionDurations.get(id) || 0, entry.duration || 0));
    }), { type: 'event', buffered: true, durationThreshold: 40 });
    observe((entries) => entries.forEach((entry) => {
      if (entry.startTime < pageStartedAt) return;
      try {
        const url = new URL(entry.name, window.location.origin);
        if (url.origin === window.location.origin && url.pathname.startsWith('/api/') && url.pathname !== '/api/analytics/events' && ['fetch','xmlhttprequest'].includes(entry.initiatorType)) apiRequestCount += 1;
      } catch { /* ignore malformed resource entries */ }
    }), { type: 'resource', buffered: true });


    if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(track, { timeout: 2500 });
    else timerId = window.setTimeout(track, 1200);

    heartbeatId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      const seconds = Math.min(60, Math.max(0, Math.round((now - lastActiveAt) / 1000)));
      if (seconds > 0) trackStorefrontEngagement(seconds);
      else sendAnalyticsEvent('heartbeat');
      lastActiveAt = now;
    }, 30000);

    const onVisibility = () => {
      const now = Date.now();
      if (document.visibilityState === 'hidden') {
        const seconds = Math.min(60, Math.max(0, Math.round((now - lastActiveAt) / 1000)));
        if (seconds > 0) trackStorefrontEngagement(seconds);
        flushVitals();
      }
      lastActiveAt = now;
    };
    const onPageHide = () => {
      const seconds = Math.min(60, Math.max(0, Math.round((Date.now() - lastActiveAt) / 1000)));
      if (seconds > 0) trackStorefrontEngagement(seconds);
      flushVitals();
    };
    const safeErrorToken = (value, fallback) => {
      const token = String(value || '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 36);
      return token || fallback;
    };
    const onError = (event) => {
      const target = event.target;
      if (target && target !== window && String(target.tagName || '').toLowerCase() === 'img') {
        sendAnalyticsEvent('image_error', { errorType: 'image_load', errorMessage: 'Image failed to load.' });
        return;
      }
      const resourceTag = target && target !== window ? String(target.tagName || '').toUpperCase() : '';
      const errorType = event.error?.name
        ? safeErrorToken(event.error.name, 'JavaScriptError')
        : resourceTag ? `ResourceLoadError:${safeErrorToken(resourceTag, 'RESOURCE')}` : 'JavaScriptError';
      const status = Number(event.error?.status);
      sendAnalyticsEvent('js_error', {
        errorType,
        errorMessage: 'Client-side JavaScript or resource error.',
        ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status: String(status) } : {}),
      });
    };
    const onRejection = (event) => {
      const reason = event.reason;
      const reasonName = reason && typeof reason === 'object' ? reason.name : typeof reason;
      const reasonCode = reason && typeof reason === 'object' ? reason.code : '';
      const status = Number(reason && typeof reason === 'object' ? reason.status : NaN);
      const errorType = `UnhandledRejection:${safeErrorToken(reasonName, 'Unknown')}${reasonCode ? `:${safeErrorToken(reasonCode, 'CODE')}` : ''}`.slice(0, 60);
      sendAnalyticsEvent('js_error', {
        errorType,
        errorMessage: 'Unhandled promise rejection.',
        ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status: String(status) } : {}),
      });
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide, { once: true });
    window.addEventListener('error', onError, true);
    window.addEventListener('unhandledrejection', onRejection);

    return () => {
      cancelled = true;
      if (idleId !== null && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
      if (timerId !== null) window.clearTimeout(timerId);
      if (heartbeatId !== null) window.clearInterval(heartbeatId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('error', onError, true);
      window.removeEventListener('unhandledrejection', onRejection);
      const seconds = Math.min(60, Math.max(0, Math.round((Date.now() - lastActiveAt) / 1000)));
      if (seconds > 0 && document.visibilityState === 'visible') trackStorefrontEngagement(seconds);
      flushVitals();
    };
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const selectors = '.afsana-ref-inner-hero,.afsana-ref-hero,.afsana-ref-collection-hero,.afsana-world-reel,[data-analytics-banner],section[aria-label*="banner" i]';
    const visibleBanners = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting || entry.target.getAttribute('data-afsana-analytics-seen') === '1') return;
        const element = entry.target;
        element.setAttribute('data-afsana-analytics-seen', '1');
        const title = element.querySelector('h1,h2')?.textContent?.trim()?.slice(0, 120) || element.getAttribute('aria-label') || 'AFSANA banner';
        const bannerId = (window.location.pathname + ':' + title).slice(0, 100);
        sendAnalyticsEvent('banner_view', { bannerId, bannerTitle: title });
        visibleBanners.unobserve(element);
      });
    }, { threshold: 0.35 });

    const observeBanners = () => {
      document.querySelectorAll(selectors).forEach((element) => {
        if (element.getAttribute('data-afsana-analytics-seen') !== '1') visibleBanners.observe(element);
      });
    };
    const mutations = new MutationObserver(observeBanners);
    mutations.observe(document.body, { childList: true, subtree: true });
    observeBanners();

    return () => {
      mutations.disconnect();
      visibleBanners.disconnect();
    };
  }, []);

  useEffect(() => {
    const onClick = (event) => {
      const element = event.target?.closest?.('a,button');
      if (!element || element.closest('header,nav,[role="navigation"]')) return;
      const hero = element.closest('.afsana-ref-inner-hero,.afsana-ref-hero,.afsana-ref-collection-hero,.afsana-world-reel,[data-analytics-banner],section[aria-label*="banner" i]');
      const classes = typeof element.className === 'string' ? element.className : '';
      if (!hero && !/(btn|button|cta|banner|shop-now|buy-now)/i.test(classes) && !element.hasAttribute('data-analytics')) return;
      const title = hero?.querySelector('h1,h2')?.textContent?.trim()?.slice(0, 120) || '';
      let targetPath = '';
      try {
        const href = element.getAttribute('href');
        if (href) {
          const url = new URL(href, window.location.origin);
          targetPath = url.origin === window.location.origin ? url.pathname : '';
        }
      } catch { targetPath = ''; }
      const clickEvent = {
        bannerTitle: hero ? title : '',
        buttonLabel: String(element.textContent || element.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 120),
        ...(targetPath ? { targetPath } : {}),
      };
      sendAnalyticsEvent(hero ? 'banner_click' : 'cta_click', clickEvent);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  return null;
}
export default function App() {
  return (
    <>
      <TrafficTracker />
      <SeoController />
      {/* Route loading is already handled by the Suspense fallback below. */}
      <Suspense fallback={window.location.pathname.startsWith("/admin") ? <AfsanaLoader suspense /> : <AfsanaLoader suspense />}>
        <Routes>
          <Route element={<AdminAuthScope />}>
            <Route path="/admin/login" element={<LoginPage />} />
          <Route path="/admin/change-password" element={<ChangePasswordPage />} />
          <Route path="/admin" element={page('dashboard.view', <Dashboard />)} />
          <Route path="/admin/analytics" element={page(undefined, <AnalyticsPage />)} />
          <Route path="/admin/products" element={page('products.view', <ProductsList />)} />
          <Route path="/admin/catalog" element={page('categories.view', <CatalogPage />)} />
          <Route path="/admin/inventory" element={page('inventory.view', <InventoryList />)} />
          <Route path="/admin/orders" element={page('orders.view', <OrdersList />)} />
          <Route path="/admin/returns" element={page('returns.view', <ReturnsList />)} />
          <Route path="/admin/shipping" element={page('shipping.view', <ShippingPage />)} />
          <Route path="/admin/customers" element={page('customers.view', <CustomersList />)} />
          <Route path="/admin/email-marketing" element={page('campaigns.view', <EmailMarketingPage />)} />
          <Route path="/admin/whatsapp-marketing" element={page('campaigns.view', <WhatsAppMarketingPage />)} />
          <Route path="/admin/reviews" element={page('reviews.view', <ReviewsList />)} />
          <Route path="/admin/finance" element={page('finance.view', <FinancePage />)} />
          <Route path="/admin/growth" element={page('dashboard.view', <GrowthPage />)} />
          <Route path="/admin/accountant" element={page('finance.view', <VirtualAccountantPage />)} />
          <Route path="/admin/marketing" element={page('coupons.view', <CouponsList />)} />
          <Route path="/admin/privilege" element={page('coupons.view', <PrivilegeRewardsPage />)} />
          <Route path="/admin/cms" element={page('homepage.view', <CmsPage />)} />
          <Route path="/admin/settings" element={page('settings.view', <SettingsPage />)} />
          <Route path="/admin/backup" element={page('backup.export', <BackupPage />)} />
          <Route path="/admin/storage" element={page('backup.export', <StoragePage />)} />
          <Route path="/admin/staff-management" element={page(undefined, <StaffManagementPage />)} />
          <Route path="/admin/staff" element={page(undefined, <StaffPage />)} />
          <Route path="/admin/agent-operations" element={page(undefined, <AgentOperationsPage />)} />
          <Route path="/admin/team-room" element={page("teamRoom.view", <AgentOperationsPage forceAdminView />)} />
          <Route path="/admin/agent-profit-settings" element={page("agentCommissions.edit", <AgentProfitSettingsPage />)} />
          <Route path="/admin/agent-stock-requests" element={page("agentInventory.approve", <AgentStockRequestsPage />)} />
          <Route path="/admin/influencer-requests" element={page("referrals.view", <InfluencerRequestsPage />)} />
          <Route path="/admin/account" element={page(undefined, <MyAccountPage />)} />
          <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          </Route>

          <Route element={<ShopLayout />}>
            <Route path="/login" element={<CustomerLoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />
            <Route path="/" element={<HomePage />} />
            <Route path="/shop" element={<><ManagedCmsPage pageKey="collection_before" /><ShopPage /><ManagedCmsPage pageKey="collection_after" /></>} />
            <Route path="/about" element={<ManagedCmsPage pageKey="house" fallback={<AboutPage />} />} />
            <Route path="/journal/:slug" element={<JournalArticlePage />} />
            <Route path="/journal" element={<ManagedCmsPage pageKey="journal" fallback={<JournalPage />} />} />
            <Route path="/discover" element={<ManagedCmsPage pageKey="discover" fallback={<ScentFinderPage />} />} />
            <Route path="/gifting" element={<ManagedCmsPage pageKey="gifting" fallback={<GiftingPage />} />} />
            <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
            <Route path="/data-deletion" element={<DataDeletionPage />} />
            <Route path="/terms-of-service" element={<TermsOfServicePage />} />
            <Route path="/terms" element={<Navigate to="/terms-of-service" replace />} />
            <Route path="/product/:slug" element={<><ManagedCmsPage pageKey="product_before" /><ProductPage /><ManagedCmsPage pageKey="product_after" /></>} />
            <Route path="/cart" element={<><ManagedCmsPage pageKey="cart_before" /><CartPage /><ManagedCmsPage pageKey="cart_after" /></>} />
            <Route path="/checkout" element={<><ManagedCmsPage pageKey="checkout_before" /><CheckoutPage /><ManagedCmsPage pageKey="checkout_after" /></>} />
            <Route path="/order-success/:orderNumber" element={<OrderSuccessPage />} />
            <Route path="/track" element={<><ManagedCmsPage pageKey="track_before" /><TrackOrderPage /><ManagedCmsPage pageKey="track_after" /></>} />
            <Route path="/privilege" element={<PrivilegePage />} />
            <Route path="/contact" element={<><ManagedCmsPage pageKey="contact_before" /><ContactPage /><ManagedCmsPage pageKey="contact_after" /></>} />
            <Route path="/wishlist" element={<WishlistPage />} />
            <Route path="/account" element={mine(<AccountPage />)} />
            <Route path="/account/orders/:orderNumber" element={mine(<OrderDetailPage />)} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
