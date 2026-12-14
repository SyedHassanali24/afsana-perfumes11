import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Database, HardDrive, RefreshCw, Trash2 } from "lucide-react";
import useApi from "../../src/hooks/useApi";
import { CACHE_EVENT, getApiCacheStats } from "../../src/services/api";
import { storageApi } from "../../src/services";
import Card from "../components/Card";
import Button from "../components/Button";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

const formatBytes = (value) => {
  const bytes = Math.max(0, Number(value) || 0);
  if (!bytes) return "0 B";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
};

export default function StoragePage() {
  const { data, error, loading, reload } = useApi(() => storageApi.get(), []);
  const [browserCache, setBrowserCache] = useState(() => getApiCacheStats());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearResult, setClearResult] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const update = () => setBrowserCache(getApiCacheStats());
    window.addEventListener(CACHE_EVENT, update);
    return () => window.removeEventListener(CACHE_EVENT, update);
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    try { await reload(); }
    finally { setRefreshing(false); }
  };

  const clearAllCaches = async (password) => {
    const result = await storageApi.clearAllCaches({ confirmPassword: password });
    setClearResult(result);
    await reload();
    setBrowserCache(getApiCacheStats());
  };

  const roomStorage = data?.teamRoomStorage || {};
  const cache = data?.cache || {};
  const edge = clearResult?.edgeCache || null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#7461a6]">System management</p>
          <h1 className="mt-1 text-2xl font-semibold text-ink">Storage & cache</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">A single place to review chat storage and clear the project's managed caches.</p>
        </div>
        <Button variant="secondary" onClick={refresh} disabled={refreshing || loading} icon={RefreshCw}>
          {refreshing ? "Refreshing…" : "Refresh"}
        </Button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error.message || "Storage information could not be loaded."}</div>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eee9f7] text-[#59467f]"><Database className="h-5 w-5"/></span>
            <div>
              <h2 className="text-lg font-semibold text-ink">All project caches</h2>
              <p className="text-sm text-ink-muted">One password-confirmed action clears every managed cache layer together.</p>
            </div>
          </div>
          <span className="rounded-full bg-bg px-3 py-1 text-xs font-semibold text-ink-muted">One central control</span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-bg p-4">
            <p className="text-xs font-medium text-ink-muted">Browser API cache · this browser</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-ink">{formatBytes(browserCache.bytes)}</p>
            <p className="mt-1 text-xs text-ink-muted">{browserCache.active} active cached requests</p>
          </div>
          <div className="rounded-xl border border-border bg-bg p-4">
            <p className="text-xs font-medium text-ink-muted">Backend public API cache</p>
            <p className="mt-1 text-xl font-semibold tabular-nums text-ink">{cache.backendPublicApiEntries == null ? "—" : cache.backendPublicApiEntries}</p>
            <p className="mt-1 text-xs text-ink-muted">{cache.backendCacheAvailable ? "Persistent cache entries currently stored" : "Backend cache count unavailable"}</p>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-border px-4 py-3">
          <p className="text-sm font-semibold text-ink">Included in the same clear action</p>
          <p className="mt-1 text-sm text-ink-muted">Browser API memory/session cache, MongoDB Durable Object public API cache, Cloudflare Worker public API cache, media cache, and product sitemap cache.</p>
        </div>
        <p className="mt-2 text-xs text-ink-muted">Cloudflare Worker Cache API deletion applies in the data centre serving this request. Other data centres may retain edge copies until their cache lifetime expires. Static assets already cached on each visitor's device cannot be remotely erased.</p>

        {clearResult && (
          <div className={edge?.complete === false ? "mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" : "mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"}>
            <div className="flex items-center gap-2 font-semibold">
              {edge?.complete === false ? <AlertTriangle className="h-4 w-4"/> : <CheckCircle2 className="h-4 w-4"/>}
              {edge?.complete === false ? "Backend cache cleared; some Worker edge keys need a retry." : "Managed caches cleared in this browser and the serving Cloudflare data centre."}
            </div>
            {edge && <p className="mt-1">Worker edge keys checked: {edge.keysConsidered || 0} · deleted: {edge.deleted || 0} · already absent: {edge.alreadyAbsent || 0} · failed: {edge.failed || 0}.</p>}
            <p className="mt-1">Persistent backend cache entries deleted: {clearResult.publicApiEntriesDeleted ?? 0}.</p>
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-xs text-ink-muted">No product, order, CMS, media source file or chat history is deleted by this cache action. Password confirmation is required every time.</p>
          <Button variant="danger" icon={Trash2} onClick={() => setConfirmOpen(true)}>Clear all project caches</Button>
        </div>
      </Card>

      <Card>
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#eee9f7] text-[#59467f]"><HardDrive className="h-5 w-5"/></span>
          <div>
            <h2 className="text-lg font-semibold text-ink">Team Room storage</h2>
            <p className="text-sm text-ink-muted">Current MongoDB storage used by messages and attached files.</p>
          </div>
        </div>
        {loading && !data ? <p className="mt-5 text-sm text-ink-muted">Loading storage usage…</p> : (
          <div className="mt-5 grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-border bg-bg p-4"><p className="text-xs text-ink-muted">Attachment data</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{formatBytes(roomStorage.attachmentBytes)}</p></div>
            <div className="rounded-xl border border-border bg-bg p-4"><p className="text-xs text-ink-muted">Files / voice notes</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{roomStorage.attachments || 0}</p></div>
            <div className="rounded-xl border border-border bg-bg p-4"><p className="text-xs text-ink-muted">Messages</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{roomStorage.messages || 0}</p></div>
            <div className="rounded-xl border border-border bg-bg p-4"><p className="text-xs text-ink-muted">Conversations</p><p className="mt-1 text-lg font-semibold tabular-nums text-ink">{roomStorage.rooms || 0}</p></div>
          </div>
        )}
        <p className="mt-4 text-sm text-ink-muted">Each conversation has a 3 MB total attachment quota. In Team Room, the Owner can choose “Clear this chat” and confirm their password. That permanently deletes that conversation’s messages and embedded files from MongoDB for everyone, while keeping the room and members so the same chat can be reused.</p>
      </Card>

      <ConfirmPasswordModal
        open={confirmOpen}
        title="Clear all project caches?"
        message="This clears the managed browser API cache and backend/Cloudflare cache layers. It does not delete products, media originals, orders, chat messages or other business records."
        confirmLabel="Clear all caches"
        danger
        onClose={() => setConfirmOpen(false)}
        onConfirm={clearAllCaches}
      />
    </div>
  );
}
