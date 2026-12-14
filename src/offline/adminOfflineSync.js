import { inventoryApi } from "../services";
import {
  getOfflineSyncSummary,
  getPendingOfflineMutations,
  isAdminPwaRuntime,
  updateOfflineMutation,
} from "./adminOfflineStore";

let activeSync = null;

export async function syncPendingOfflineMutations(accountId) {
  if (!isAdminPwaRuntime() || !accountId || typeof navigator === "undefined" || !navigator.onLine) {
    return getOfflineSyncSummary(accountId);
  }
  if (activeSync) return activeSync;

  activeSync = (async () => {
    const pending = await getPendingOfflineMutations(accountId);
    for (const mutation of pending) {
      if (typeof navigator !== "undefined" && !navigator.onLine) break;

      await updateOfflineMutation(mutation.key, { status: "syncing", error: "" });
      try {
        const response = await inventoryApi.setThreshold(
          mutation.variantId,
          mutation.lowStockThreshold,
          {
            expectedUpdatedAt: mutation.expectedUpdatedAt,
            idempotencyKey: mutation.idempotencyKey,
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
    return getOfflineSyncSummary(accountId);
  })().finally(() => { activeSync = null; });

  return activeSync;
}
