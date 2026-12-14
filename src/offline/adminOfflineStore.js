const DB_NAME = "afsana-admin-offline-v1";
const DB_VERSION = 1;
const META_STORE = "meta";
const SNAPSHOT_STORE = "snapshots";
const AUTH_KEY = "last-auth";
const AUTH_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS_PER_ACCOUNT = 60;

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
    path === "/inventory" ||
    path === "/inventory/summary";
}

export function setActiveOfflineUser(accountId) {
  activeAccountId = accountId ? String(accountId) : null;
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

export async function loadOfflineAuthSnapshot() {
  if (!isAdminPwaRuntime()) return null;
  const snapshot = await readRecord(META_STORE, AUTH_KEY).catch(() => null);
  if (!snapshot?.accountId || !snapshot?.user || !snapshot?.permissions) return null;
  if (snapshot.mustChangePassword || Date.now() - Number(snapshot.savedAt || 0) > AUTH_MAX_AGE_MS) {
    await clearOfflineAccount(snapshot.accountId).catch(() => {});
    return null;
  }
  activeAccountId = String(snapshot.accountId);
  return {
    accountId: activeAccountId,
    user: snapshot.user,
    permissions: snapshot.permissions,
    savedAt: snapshot.savedAt,
  };
}

export async function saveOfflineReadSnapshot(cacheKey, pathname, data) {
  if (!isAdminPwaRuntime() || !activeAccountId || !isOfflineCacheablePath(pathname)) return false;
  let serialized;
  try { serialized = JSON.stringify(data); } catch { return false; }
  if (serialized.length > 1_000_000) return false;

  const key = activeAccountId + "|" + String(cacheKey);
  const record = {
    key,
    accountId: activeAccountId,
    pathname: String(pathname),
    data,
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

  for (const target of targets) await removeSnapshotsForAccount(target).catch(() => {});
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
  return true;
}
