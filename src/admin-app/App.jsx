import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { AuthProvider } from "../auth/AuthContext";
import RequireAuth from "../auth/RequireAuth";
import LoginPage from "../auth/LoginPage";
import ChangePasswordPage from "../auth/ChangePasswordPage";
import { getOfflineCacheStatus, getOfflineSyncSummary } from "../offline/adminOfflineStore";

const AdminLayout = lazy(() => import("../../admin/components/AdminLayout"));
const Dashboard = lazy(() => import("../../admin/dashboard/Dashboard"));
const AnalyticsPage = lazy(() => import("../../admin/dashboard/AnalyticsPage"));
const CouponsList = lazy(() => import("../../admin/coupons/CouponsList"));
const PrivilegeRewardsPage = lazy(() => import("../../admin/marketing/PrivilegeRewardsPage"));
const CmsPage = lazy(() => import("../../admin/cms/CmsPage"));
const ProductsList = lazy(() => import("../../admin/products/ProductsList"));
const InventoryList = lazy(() => import("../../admin/inventory/InventoryList"));
const OrdersList = lazy(() => import("../../admin/orders/OrdersList"));
const CatalogPage = lazy(() => import("../../admin/catalog/CatalogPage"));
const ReturnsList = lazy(() => import("../../admin/returns/ReturnsList"));
const ShippingPage = lazy(() => import("../../admin/shipping/ShippingPage"));
const CustomersList = lazy(() => import("../../admin/customers/CustomersList"));
const EmailMarketingPage = lazy(() => import("../../admin/email-marketing/EmailMarketingPage"));
const WhatsAppMarketingPage = lazy(() => import("../../admin/whatsapp-marketing/WhatsAppMarketingPage"));
const ReviewsList = lazy(() => import("../../admin/reviews/ReviewsList"));
const FinancePage = lazy(() => import("../../admin/finance/FinancePage"));
const GrowthPage = lazy(() => import("../../admin/growth/GrowthPage"));
const VirtualAccountantPage = lazy(() => import("../../admin/accountant/VirtualAccountantPage"));
const BackupPage = lazy(() => import("../../admin/backup/BackupPage"));
const StoragePage = lazy(() => import("../../admin/storage/StoragePage"));
const SettingsPage = lazy(() => import("../../admin/settings/SettingsPage"));
const StaffPage = lazy(() => import("../../admin/staff/StaffPage"));
const AgentOperationsPage = lazy(() => import("../../admin/agent-operations/AgentOperationsPage"));
const MyAccountPage = lazy(() => import("../../admin/account/MyAccountPage"));

function AdminAuthScope() {
  return <AuthProvider><Outlet /></AuthProvider>;
}

const page = (permission, element) => (
  <RequireAuth permission={permission}>
    <AdminLayout>{element}</AdminLayout>
  </RequireAuth>
);

function AdminAppStatus() {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [cacheStatus, setCacheStatus] = useState({ entries: 0, lastSavedAt: null });
  const [syncStatus, setSyncStatus] = useState({ pending: 0, syncing: 0, synced: 0, conflict: 0, failed: 0, lastSyncedAt: null });

  useEffect(() => {
    let cancelled = false;
    const refreshCacheStatus = async () => {
      const [cache, sync] = await Promise.all([
        getOfflineCacheStatus().catch(() => ({ entries: 0, lastSavedAt: null })),
        getOfflineSyncSummary().catch(() => ({ pending: 0, syncing: 0, synced: 0, conflict: 0, failed: 0, lastSyncedAt: null })),
      ]);
      if (!cancelled) {
        setCacheStatus(cache);
        setSyncStatus(sync);
      }
    };
    const onCacheChange = () => { void refreshCacheStatus(); };
    void refreshCacheStatus();
    const events = [
      "afsana:offline-auth-saved",
      "afsana:offline-snapshot-saved",
      "afsana:offline-snapshot-used",
      "afsana:offline-sync-queue-changed",
      "afsana:offline-cache-cleared",
      "afsana:offline-sync-complete",
    ];
    events.forEach((eventName) => window.addEventListener(eventName, onCacheChange));
    return () => {
      cancelled = true;
      events.forEach((eventName) => window.removeEventListener(eventName, onCacheChange));
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onInstallPrompt = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    setInstallPrompt(null);
  };

  const hasSyncIssues = syncStatus.pending > 0 || syncStatus.syncing > 0 || syncStatus.conflict > 0 || syncStatus.failed > 0;
  const recentlySynced = syncStatus.lastSyncedAt && Date.now() - syncStatus.lastSyncedAt < 30000;
  const visible = !online || (installPrompt && !dismissed) || hasSyncIssues || recentlySynced;
  if (!visible) return null;

  return (
    <div className="afsana-pwa-status" role="status" aria-live="polite">
      <span className={online ? "afsana-pwa-dot is-online" : "afsana-pwa-dot is-offline"} />
      <div className="afsana-pwa-status-copy">
        <strong>{online ? "AFSANA Admin is online" : "You are offline"}</strong>
        {!online && (
          <small>
            {cacheStatus.entries > 0
              ? `Read-only offline cache: ${cacheStatus.entries} product/stock views available.${cacheStatus.lastSavedAt ? ` Last fetched ${new Date(cacheStatus.lastSavedAt).toLocaleString()}.` : ""} Other modules need internet.`
              : "No product or stock records have been synced to this device yet. Connect and open Products or Inventory once. Only low-stock alert levels can be saved offline."}
          </small>
        )}
        {!online && syncStatus.pending > 0 && <small>{syncStatus.pending} low-stock alert change(s) are saved locally and Pending Sync until you reconnect.</small>}
        {!online && syncStatus.syncing > 0 && <small>Sync will resume when the connection returns.</small>}
        {online && syncStatus.pending > 0 && <small>{syncStatus.pending} low-stock alert change(s) pending sync.</small>}
        {online && syncStatus.syncing > 0 && <small>Syncing low-stock alert changes with AFSANA.</small>}
        {syncStatus.conflict > 0 && <small>Conflict: {syncStatus.conflict} inventory change(s) need review because the server record changed elsewhere.</small>}
        {syncStatus.failed > 0 && <small>{syncStatus.failed} failed sync item(s): review access or validation before retrying.</small>}
        {online && recentlySynced && syncStatus.synced > 0 && <small>Synced successfully at {new Date(syncStatus.lastSyncedAt).toLocaleTimeString()}.</small>}
      </div>
      {installPrompt && (
        <button type="button" className="afsana-pwa-install" onClick={install}>Install app</button>
      )}
      {online && installPrompt && (
        <button type="button" className="afsana-pwa-dismiss" onClick={() => setDismissed(true)} aria-label="Dismiss install prompt">×</button>
      )}
    </div>
  );
}

function LoadingScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg text-ink-muted text-sm" role="status">
      Loading AFSANA Admin…
    </div>
  );
}

export default function AdminApp() {
  return (
    <>
      <AdminAppStatus />
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<Navigate to="/admin" replace />} />
          <Route element={<AdminAuthScope />}>
            <Route path="/admin/login" element={<LoginPage />} />
            <Route path="/admin/change-password" element={<ChangePasswordPage />} />
            <Route path="/admin" element={page("dashboard.view", <Dashboard />)} />
            <Route path="/admin/analytics" element={page(undefined, <AnalyticsPage />)} />
            <Route path="/admin/products" element={page("products.view", <ProductsList />)} />
            <Route path="/admin/catalog" element={page("categories.view", <CatalogPage />)} />
            <Route path="/admin/inventory" element={page("inventory.view", <InventoryList />)} />
            <Route path="/admin/orders" element={page("orders.view", <OrdersList />)} />
            <Route path="/admin/returns" element={page("returns.view", <ReturnsList />)} />
            <Route path="/admin/shipping" element={page("shipping.view", <ShippingPage />)} />
            <Route path="/admin/customers" element={page("customers.view", <CustomersList />)} />
            <Route path="/admin/email-marketing" element={page("campaigns.view", <EmailMarketingPage />)} />
            <Route path="/admin/whatsapp-marketing" element={page("campaigns.view", <WhatsAppMarketingPage />)} />
            <Route path="/admin/reviews" element={page("reviews.view", <ReviewsList />)} />
            <Route path="/admin/finance" element={page("finance.view", <FinancePage />)} />
            <Route path="/admin/growth" element={page("dashboard.view", <GrowthPage />)} />
            <Route path="/admin/accountant" element={page("finance.view", <VirtualAccountantPage />)} />
            <Route path="/admin/marketing" element={page("coupons.view", <CouponsList />)} />
            <Route path="/admin/privilege" element={page("coupons.view", <PrivilegeRewardsPage />)} />
            <Route path="/admin/cms" element={page("homepage.view", <CmsPage />)} />
            <Route path="/admin/settings" element={page("settings.view", <SettingsPage />)} />
            <Route path="/admin/backup" element={page("backup.export", <BackupPage />)} />
            <Route path="/admin/storage" element={page("backup.export", <StoragePage />)} />
            <Route path="/admin/staff" element={page(undefined, <StaffPage />)} />
            <Route path="/admin/agent-operations" element={page(undefined, <AgentOperationsPage />)} />
            <Route path="/admin/account" element={page(undefined, <MyAccountPage />)} />
            <Route path="/admin/*" element={<Navigate to="/admin" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
      </Suspense>
    </>
  );
}
