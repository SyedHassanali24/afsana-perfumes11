const DB_NAME = "afsana-admin-offline-v1";
const DB_VERSION = 2;
const META_STORE = "meta";
const SNAPSHOT_STORE = "snapshots";
const OUTBOX_STORE = "outbox";
const AUTH_KEY = "last-auth";
const AUTH_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS_PER_ACCOUNT = 60;
const MAX_PENDING_MUTATIONS_PER_ACCOUNT = 60;
const MAX_OUTBOX_RECORDS_PER_ACCOUNT = 100;

let databasePromise = null;
let activeAccountId = null;

export function isAdminPwaRuntime() {
  return typeof window !== "undefined" &&
    (window.location.pathname === "/admin-app" || window.location.pathname.startsWith("/admin-app/"));
}

// Only non-personal catalog and stock reads are persisted in this first offline-data phase.
// Orders, customers, finance, staff, messages, security, backups and campaign contacts are excluded.
export function isOfflineCacheablePath(pathname) {
  const path = String(pathname || "").split("?")[0];
  return path === "/products/admin/list" ||
    path === "/products/admin/categories" ||
    /^\/products\/admin\/[a-f0-9]{24}$/i.test(path) ||
    /^\/taxonomy\/(categories|collections|brands|fragrance-families)$/.test(path) ||
    path === "/inventory" ||
    path === "/inventory/summary";
}

// Product edit-detail reads are useful offline, but the raw Admin API also
// contains costPrice, creator IDs and internal catalog metadata. Persist only
// the exact fields the existing form mapper needs to render a read-only view.
function offlineReadProjection(pathname, data) {
  const path = String(pathname || "").split("?")[0];
  if (!data || typeof data !== "object") return data;

  const taxonomyMatch = path.match(/^\/taxonomy\/(categories|collections|brands|fragrance-families)$/);
  if (taxonomyMatch && Array.isArray(data.items)) {
    const pagination = data.pagination && typeof data.pagination === "object" ? data.pagination : {};
    return {
      ...(data.success === undefined ? {} : { success: data.success }),
      items: data.items.map((item) => ({
        id: String(item?.id || item?._id || ""),
        name: String(item?.name || ""),
        slug: String(item?.slug || ""),
        parentId: item?.parentId ? String(item.parentId) : null,
        productCount: Math.max(0, Number(item?.productCount) || 0),
        sortOrder: Number(item?.sortOrder) || 0,
        isActive: item?.isActive === true,
      })),
      ...(data.pagination ? { pagination: {
        total: Math.max(0, Number(pagination.total) || 0),
        page: Math.max(1, Number(pagination.page) || 1),
        limit: Math.max(1, Number(pagination.limit) || 1),
        pages: Math.max(1, Number(pagination.pages) || 1),
      } } : {}),
    };
  }

  if (!/^\/products\/admin\/[a-f0-9]{24}$/i.test(path)) return data;

  const product = data.product && typeof data.product === "object" ? data.product : {};
  const content = product.content && typeof product.content === "object" ? product.content : {};
  const fragrance = product.fragrance && typeof product.fragrance === "object" ? product.fragrance : {};
  const notes = product.notes && typeof product.notes === "object" ? product.notes : {};
  return {
    ...(data.success === undefined ? {} : { success: data.success }),
    product: {
      name: String(product.name || ""),
      sku: String(product.sku || ""),
      categoryId: product.categoryId || "",
      brandId: product.brandId || "",
      status: String(product.status || "Draft"),
      content: { shortDescription: String(content.shortDescription || "") },
      fragrance: {
        ...(fragrance.familyId ? { familyId: fragrance.familyId } : {}),
        gender: String(fragrance.gender || ""),
        concentration: String(fragrance.concentration || ""),
      },
      notes: {
        top: Array.isArray(notes.top) ? notes.top.map(String) : [],
        heart: Array.isArray(notes.heart) ? notes.heart.map(String) : [],
        base: Array.isArray(notes.base) ? notes.base.map(String) : [],
      },
      collectionIds: Array.isArray(product.collectionIds) ? product.collectionIds : [],
      media: Array.isArray(product.media) ? product.media.map((item) => ({
        url: String(item?.url || ""),
        alt: String(item?.alt || ""),
        kind: String(item?.kind || "gallery"),
        sortOrder: Number(item?.sortOrder || 0),
      })) : [],
    },
    variants: Array.isArray(data.variants) ? data.variants.map((variant) => ({
      _id: variant?._id,
      label: String(variant?.label || ""),
      sizeMl: Number(variant?.sizeMl || 0),
      sku: String(variant?.sku || ""),
      barcode: String(variant?.barcode || ""),
      price: Number(variant?.price || 0),
      salePrice: Number(variant?.salePrice || 0),
      stock: {
        current: Number(variant?.stock?.current || 0),
        reserved: Number(variant?.stock?.reserved || 0),
      },
    })) : [],
  };
}

export function setActiveOfflineUser(accountId) {
  activeAccountId = accountId ? String(accountId) : null;
}

export function getActiveOfflineAccountId() {
  return activeAccountId;
}

function openDatabase() {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB is unavailable."));
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) db.createObjectStore(SNAPSHOT_STORE, { keyPath: "key" });
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) db.createObjectStore(OUTBOX_STORE, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline storage."));
    request.onblocked = () => reject(new Error("Offline storage upgrade is blocked by another tab."));
  }).catch((error) => {
    databasePromise = null;
    throw error;
  });

  return databasePromise;
}

function readRecord(storeName, key) {
  return openDatabase().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const request = tx.objectStore(storeName).get(key);
    let result = null;
    request.onsuccess = () => { result = request.result || null; };
    request.onerror = () => reject(request.error || new Error("Offline storage read failed."));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("Offline storage read failed."));
    tx.onabort = () => reject(tx.error || new Error("Offline storage read was aborted."));
  }));
}

function writeRecord(storeName, record) {
  return openDatabase().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    tx.objectStore(storeName).put(record);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Offline storage write failed."));
    tx.onabort = () => reject(tx.error || new Error("Offline storage write was aborted."));
  }));
}


function emitOfflineSyncChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-sync-queue-changed"));
}

function readAllRecords(storeName) {
  return openDatabase().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const request = tx.objectStore(storeName).getAll();
    let rows = [];
    request.onsuccess = () => { rows = request.result || []; };
    request.onerror = () => reject(request.error || new Error("Offline storage read failed."));
    tx.oncomplete = () => resolve(rows);
    tx.onerror = () => reject(tx.error || new Error("Offline storage read failed."));
    tx.onabort = () => reject(tx.error || new Error("Offline storage read was aborted."));
  }));
}

async function removeOutboxForAccount(accountId) {
  if (!accountId) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OUTBOX_STORE);
    const request = store.getAll();
    request.onsuccess = () => {
      (request.result || []).filter((item) => item.accountId === String(accountId))
        .forEach((item) => store.delete(item.key));
    };
    request.onerror = () => reject(request.error || new Error("Could not clear offline changes."));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not clear offline changes."));
    tx.onabort = () => reject(tx.error || new Error("Offline change cleanup was aborted."));
  });
}

export async function queueOfflineThreshold({ variantId, lowStockThreshold, expectedUpdatedAt, idempotencyKey, itemLabel, sku } = {}) {
  if (!isAdminPwaRuntime() || !activeAccountId) throw new Error("An active Admin PWA account is required for offline changes.");
  const id = String(variantId || "");
  const key = String(idempotencyKey || "");
  const version = expectedUpdatedAt instanceof Date ? expectedUpdatedAt.toISOString() : String(expectedUpdatedAt || "");
  if (!/^[a-f0-9]{24}$/i.test(id)) throw new Error("A valid inventory variant is required.");
  if (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0 || lowStockThreshold > 100000) throw new Error("Enter a valid low-stock alert level.");
  if (!Number.isFinite(Date.parse(version))) throw new Error("Refresh inventory online once before editing this alert offline.");
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new Error("A valid sync request key is required.");

  const storageKey = activeAccountId + "|" + key;
  const existing = await readRecord(OUTBOX_STORE, storageKey).catch(() => null);
  if (existing) return { queued: true, status: existing.status, key: storageKey };

  const records = (await readAllRecords(OUTBOX_STORE).catch(() => []))
    .filter((item) => item.accountId === activeAccountId);
  const activeRecords = records.filter((item) => ["pending", "syncing"].includes(item.status));
  if (activeRecords.some((item) => item.kind === "inventory.threshold" && item.variantId === id)) {
    throw new Error("An alert-level change for this item is already pending. Reconnect and sync it before editing again.");
  }
  if (activeRecords.length >= MAX_PENDING_MUTATIONS_PER_ACCOUNT) {
    throw new Error("Offline sync queue is full. Reconnect and sync before adding another change.");
  }

  const record = {
    key: storageKey,
    accountId: activeAccountId,
    kind: "inventory.threshold",
    variantId: id,
    lowStockThreshold,
    itemLabel: String(itemLabel || "").trim().slice(0, 160),
    sku: String(sku || "").trim().slice(0, 80),
    expectedUpdatedAt: new Date(version).toISOString(),
    idempotencyKey: key,
    status: "pending",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    error: "",
  };
  await writeRecord(OUTBOX_STORE, record);
  await pruneOutbox(activeAccountId);
  emitOfflineSyncChange();
  return { queued: true, status: "pending", key: storageKey };
}

async function pruneOutbox(accountId) {
  const all = (await readAllRecords(OUTBOX_STORE).catch(() => []))
    .filter((item) => item.accountId === String(accountId));
  if (all.length <= MAX_OUTBOX_RECORDS_PER_ACCOUNT) return;
  const removable = all
    .filter((item) => ["synced", "failed", "conflict"].includes(item.status))
    .sort((a, b) => Number(a.updatedAt || a.createdAt) - Number(b.updatedAt || b.createdAt));
  const removeCount = all.length - MAX_OUTBOX_RECORDS_PER_ACCOUNT;
  const db = await openDatabase();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    removable.slice(0, removeCount).forEach((item) => tx.objectStore(OUTBOX_STORE).delete(item.key));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Could not prune offline changes."));
    tx.onabort = () => reject(tx.error || new Error("Offline change pruning was aborted."));
  });
}

export async function getPendingOfflineMutations(accountId = activeAccountId) {
  if (!accountId) return [];
  return (await readAllRecords(OUTBOX_STORE).catch(() => []))
    .filter((item) => item.accountId === String(accountId) && ["pending", "syncing"].includes(item.status))
    .sort((a, b) => Number(a.createdAt) - Number(b.createdAt));
}

export async function updateOfflineMutation(key, patch = {}) {
  const record = await readRecord(OUTBOX_STORE, String(key)).catch(() => null);
  if (!record || record.accountId !== activeAccountId) return false;
  const allowed = ["pending", "syncing", "synced", "conflict", "failed"];
  const status = allowed.includes(patch.status) ? patch.status : record.status;
  const updated = {
    ...record,
    status,
    updatedAt: Date.now(),
    ...(patch.error !== undefined ? { error: String(patch.error).slice(0, 180) } : {}),
    ...(patch.syncedAt ? { syncedAt: Number(patch.syncedAt) } : {}),
    ...(patch.serverUpdatedAt ? { serverUpdatedAt: String(patch.serverUpdatedAt) } : {}),
  };
  await writeRecord(OUTBOX_STORE, updated);
  emitOfflineSyncChange();
  return true;
}

export async function getOfflineSyncSummary(accountId = activeAccountId) {
  const summary = { pending: 0, syncing: 0, synced: 0, conflict: 0, failed: 0, lastSyncedAt: null };
  if (!accountId) return summary;
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const records = (await readAllRecords(OUTBOX_STORE).catch(() => []))
    .filter((item) => item.accountId === String(accountId) && Number(item.updatedAt || item.createdAt) >= cutoff);
  for (const item of records) {
    if (Object.prototype.hasOwnProperty.call(summary, item.status) && typeof summary[item.status] === "number") summary[item.status] += 1;
    if (item.status === "synced") summary.lastSyncedAt = Math.max(summary.lastSyncedAt || 0, Number(item.syncedAt || item.updatedAt || 0));
  }
  return summary;
}

export async function getOfflineSyncRecords(accountId = activeAccountId) {
  if (!accountId) return [];
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const records = (await readAllRecords(OUTBOX_STORE).catch(() => []))
    .filter((item) => item.accountId === String(accountId) && Number(item.updatedAt || item.createdAt) >= cutoff)
    .sort((a, b) => Number(b.updatedAt || b.createdAt) - Number(a.updatedAt || a.createdAt))
    .slice(0, 20);
  return records.map((item) => ({
    key: item.key,
    kind: item.kind,
    variantId: item.variantId,
    itemLabel: String(item.itemLabel || "").slice(0, 160),
    sku: String(item.sku || "").slice(0, 80),
    lowStockThreshold: item.lowStockThreshold,
    status: item.status,
    createdAt: Number(item.createdAt || 0),
    updatedAt: Number(item.updatedAt || item.createdAt || 0),
    syncedAt: Number(item.syncedAt || 0),
    error: String(item.error || "").slice(0, 180),
  }));
}

// Only terminal records can be removed from this device. Pending and Syncing
// mutations remain protected from accidental deletion until the server resolves them.
export async function dismissOfflineMutation(key) {
  if (!activeAccountId || !key) return false;
  const db = await openDatabase();
  let removed = false;
  await new Promise((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, "readwrite");
    const store = tx.objectStore(OUTBOX_STORE);
    const request = store.get(String(key));
    request.onsuccess = () => {
      const item = request.result;
      if (item && item.accountId === activeAccountId && ["synced", "conflict", "failed"].includes(item.status)) {
        store.delete(item.key);
        removed = true;
      }
    };
    request.onerror = () => reject(request.error || new Error("Could not read the offline change."));
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Could not remove the offline change."));
    tx.onabort = () => reject(tx.error || new Error("Offline change removal was aborted."));
  });
  if (removed) emitOfflineSyncChange();
  return removed;
}

async function removeSnapshotsForAccount(accountId) {
  if (!accountId) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    const store = tx.objectStore(SNAPSHOT_STORE);
    const prefix = String(accountId) + "|";
    const range = IDBKeyRange.bound(prefix, prefix + "\uffff");
    const cursorRequest = store.openKeyCursor(range);
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    cursorRequest.onerror = () => reject(cursorRequest.error || new Error("Could not clear offline snapshots."));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not clear offline snapshots."));
    tx.onabort = () => reject(tx.error || new Error("Offline snapshot cleanup was aborted."));
  });
}

function safeUserSnapshot(user) {
  if (!user || typeof user !== "object") return null;
  return {
    id: String(user.id || user._id || ""),
    name: String(user.name || user.fullName || "AFSANA Staff"),
    email: String(user.email || ""),
    username: String(user.username || ""),
    role: user.role && typeof user.role === "object" ? { name: String(user.role.name || "") } : String(user.role || ""),
  };
}

export async function saveOfflineAuthSnapshot({ user, permissions, mustChangePassword = false } = {}) {
  if (!isAdminPwaRuntime() || mustChangePassword) return false;
  const safeUser = safeUserSnapshot(user);
  const accountId = safeUser?.id;
  if (!accountId) return false;

  const previous = await readRecord(META_STORE, AUTH_KEY).catch(() => null);
  if (previous?.accountId && previous.accountId !== accountId) {
    await removeSnapshotsForAccount(previous.accountId).catch(() => {});
    await removeOutboxForAccount(previous.accountId).catch(() => {});
  }

  await writeRecord(META_STORE, {
    key: AUTH_KEY,
    accountId,
    user: safeUser,
    permissions: permissions && typeof permissions === "object" ? permissions : {},
    mustChangePassword: false,
    savedAt: Date.now(),
  });
  activeAccountId = accountId;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-auth-saved"));
  return true;
}

export async function invalidateOfflineAuthSnapshot() {
  const snapshot = await readRecord(META_STORE, AUTH_KEY).catch(() => null);
  if (!snapshot?.accountId) {
    activeAccountId = null;
    return false;
  }
  await writeRecord(META_STORE, {
    ...snapshot,
    user: null,
    permissions: null,
    invalidated: true,
    invalidatedAt: Date.now(),
  }).catch(() => {});
  if (activeAccountId === String(snapshot.accountId)) activeAccountId = null;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-cache-cleared"));
  return true;
}

export async function loadOfflineAuthSnapshot() {
  if (!isAdminPwaRuntime()) return null;
  const snapshot = await readRecord(META_STORE, AUTH_KEY).catch(() => null);
  if (!snapshot?.accountId || !snapshot?.user || !snapshot?.permissions || snapshot.invalidated) return null;
  if (snapshot.mustChangePassword || Date.now() - Number(snapshot.savedAt || 0) > AUTH_MAX_AGE_MS) {
    await invalidateOfflineAuthSnapshot().catch(() => {});
    return null;
  }
  activeAccountId = String(snapshot.accountId);
  if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-auth-saved"));
  return {
    accountId: activeAccountId,
    user: snapshot.user,
    permissions: snapshot.permissions,
    savedAt: snapshot.savedAt,
  };
}

export async function saveOfflineReadSnapshot(cacheKey, pathname, data) {
  if (!isAdminPwaRuntime() || !activeAccountId || !isOfflineCacheablePath(pathname)) return false;
  const snapshotData = offlineReadProjection(pathname, data);
  let serialized;
  try { serialized = JSON.stringify(snapshotData); } catch { return false; }
  if (serialized.length > 1_000_000) return false;

  const key = activeAccountId + "|" + String(cacheKey);
  const record = {
    key,
    accountId: activeAccountId,
    pathname: String(pathname),
    data: snapshotData,
    fetchedAt: Date.now(),
  };
  await writeRecord(SNAPSHOT_STORE, record);
  await pruneSnapshots(activeAccountId);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("afsana:offline-snapshot-saved", {
      detail: { pathname: record.pathname, fetchedAt: record.fetchedAt },
    }));
  }
  return true;
}

export async function loadOfflineReadSnapshot(cacheKey, pathname) {
  if (!isAdminPwaRuntime() || !activeAccountId || !isOfflineCacheablePath(pathname)) return null;
  const key = activeAccountId + "|" + String(cacheKey);
  const record = await readRecord(SNAPSHOT_STORE, key).catch(() => null);
  if (!record || record.accountId !== activeAccountId || record.pathname !== pathname) return null;
  if (Date.now() - Number(record.fetchedAt || 0) > SNAPSHOT_MAX_AGE_MS) return null;

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("afsana:offline-snapshot-used", {
      detail: { pathname: record.pathname, fetchedAt: record.fetchedAt },
    }));
  }
  return { data: record.data, fetchedAt: record.fetchedAt };
}

async function pruneSnapshots(accountId) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
    const store = tx.objectStore(SNAPSHOT_STORE);
    const prefix = String(accountId) + "|";
    const request = store.getAll(IDBKeyRange.bound(prefix, prefix + "\uffff"));
    request.onsuccess = () => {
      const records = request.result || [];
      records.sort((a, b) => Number(b.fetchedAt || 0) - Number(a.fetchedAt || 0));
      records.slice(MAX_SNAPSHOTS_PER_ACCOUNT).forEach((record) => store.delete(record.key));
    };
    request.onerror = () => reject(request.error || new Error("Could not prune offline snapshots."));
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("Could not prune offline snapshots."));
    tx.onabort = () => reject(tx.error || new Error("Offline snapshot pruning was aborted."));
  });
}

export async function getOfflineCacheStatus() {
  if (!activeAccountId) return { accountId: null, entries: 0, lastSavedAt: null };
  const db = await openDatabase().catch(() => null);
  if (!db) return { accountId: activeAccountId, entries: 0, lastSavedAt: null };
  return new Promise((resolve) => {
    const tx = db.transaction(SNAPSHOT_STORE, "readonly");
    const request = tx.objectStore(SNAPSHOT_STORE).getAll(
      IDBKeyRange.bound(activeAccountId + "|", activeAccountId + "|\uffff")
    );
    request.onsuccess = () => {
      const cutoff = Date.now() - SNAPSHOT_MAX_AGE_MS;
      const records = (request.result || []).filter((item) => Number(item.fetchedAt || 0) >= cutoff);
      resolve({
        accountId: activeAccountId,
        entries: records.length,
        lastSavedAt: records.reduce((latest, item) => Math.max(latest, Number(item.fetchedAt || 0)), 0) || null,
      });
    };
    request.onerror = () => resolve({ accountId: activeAccountId, entries: 0, lastSavedAt: null });
  });
}

export async function clearOfflineAccount(accountId) {
  const auth = await readRecord(META_STORE, AUTH_KEY).catch(() => null);
  const targets = accountId
    ? [String(accountId)]
    : [...new Set([activeAccountId, auth?.accountId].filter(Boolean).map(String))];
  if (!targets.length) return false;

  for (const target of targets) {
    await removeSnapshotsForAccount(target).catch(() => {});
    await removeOutboxForAccount(target).catch(() => {});
  }
  if (auth?.accountId && targets.includes(String(auth.accountId))) {
    const db = await openDatabase().catch(() => null);
    if (db) {
      await new Promise((resolve) => {
        const tx = db.transaction(META_STORE, "readwrite");
        tx.objectStore(META_STORE).delete(AUTH_KEY);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
        tx.onabort = resolve;
      });
    }
  }
  if (activeAccountId && targets.includes(String(activeAccountId))) activeAccountId = null;
  emitOfflineSyncChange();
  if (typeof window !== "undefined") window.dispatchEvent(new Event("afsana:offline-cache-cleared"));
  return true;
}
