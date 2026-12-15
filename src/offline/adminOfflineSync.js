import { inventoryApi } from "../services";
import {
  getActiveOfflineAccountId,
  getOfflineSyncSummary,
  getPendingOfflineMutations,
  isAdminPwaRuntime,
  updateOfflineMutation,
} from "./adminOfflineStore";

let activeSync = null;
let activeSyncAccount = null;

export async function syncPendingOfflineMutations(accountId) {
  if (!isAdminPwaRuntime() || !accountId || typeof navigator === "undefined" || !navigator.onLine) {
    return getOfflineSyncSummary(accountId);
  }
  const normalizedAccountId = String(accountId);
  if (activeSync) {
    if (activeSyncAccount === normalizedAccountId) return activeSync;
    await activeSync.catch(() => {});
    return syncPendingOfflineMutations(normalizedAccountId);
  }

  activeSyncAccount = normalizedAccountId;
  activeSync = (async () => {
    const pending = await getPendingOfflineMutations(normalizedAccountId);
    for (const mutation of pending) {
      if (typeof navigator !== "undefined" && !navigator.onLine) break;
      if (getActiveOfflineAccountId() !== normalizedAccountId) break;

      const markedSyncing = await updateOfflineMutation(mutation.key, { status: "syncing", error: "" });
      if (!markedSyncing || getActiveOfflineAccountId() !== normalizedAccountId) break;
      try {
        // Re-check immediately before sending: a different staff account may have signed in.
        if (getActiveOfflineAccountId() !== normalizedAccountId) break;
        const response = await inventoryApi.setThreshold(
          mutation.variantId,
          mutation.lowStockThreshold,
          {
            expectedUpdatedAt: mutation.expectedUpdatedAt,
            idempotencyKey: mutation.idempotencyKey,
            syncAttempt: true,
          },
        );
        await updateOfflineMutation(mutation.key, {
          status: "synced",
          syncedAt: Date.now(),
          serverUpdatedAt: response?.updatedAt || "",
          error: "",
        });
      } catch (error) {
        if (error?.status === 401) {
          // AuthContext clears all local offline data after the unauthorized event.
          break;
        }

        if (error?.status === 409 || error?.code === "STALE_WRITE" || error?.code === "IDEMPOTENCY_CONFLICT") {
          await updateOfflineMutation(mutation.key, {
            status: "conflict",
            error: "The inventory record changed elsewhere. Review the current value before applying this alert level.",
          });
          continue;
        }

        if (error?.status >= 400 && error?.status < 500) {
          await updateOfflineMutation(mutation.key, {
            status: "failed",
            error: error?.message || "The server rejected this change.",
          });
          continue;
        }

        // Network and server interruptions remain pending and reuse the same key.
        await updateOfflineMutation(mutation.key, {
          status: "pending",
          error: error?.message || "Waiting for a stable connection.",
        });
        break;
      }
    }

    if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-sync-complete"));
    return getOfflineSyncSummary(normalizedAccountId);
  })().finally(() => { activeSync = null; activeSyncAccount = null; });

  return activeSync;
}
