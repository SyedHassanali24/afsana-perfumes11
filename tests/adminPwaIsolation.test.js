const test = require("node:test");
const assert = require("node:assert/strict");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const read = (filePath) => readFile(path.resolve(__dirname, "..", filePath), "utf8");

test("PWA has its own HTML entry and standalone manifest", async () => {
  const [html, manifest] = await Promise.all([
    read("admin-app/index.html"),
    read("public/admin-app/manifest.webmanifest"),
  ]);
  assert.match(html, /\/admin-app\/manifest\.webmanifest/);
  assert.match(html, /\/src\/admin-app\/main\.jsx/);
  assert.match(manifest, /"scope": "\/admin-app\/"/);
  assert.match(manifest, /"start_url": "\/admin-app\/#\/admin"/);
});

test("PWA reuses existing admin authentication and routes without editing the storefront router", async () => {
  const [entry, app] = await Promise.all([
    read("src/admin-app/main.jsx"),
    read("src/admin-app/App.jsx"),
  ]);
  assert.match(entry, /HashRouter/);
  assert.match(entry, /\/admin-app\/sw\.js/);
  assert.match(app, /AuthProvider/);
  assert.match(app, /RequireAuth/);
  assert.match(app, /LoginPage/);
  assert.match(app, /AgentOperationsPage/);
  assert.match(app, /StoragePage/);
});

test("PWA service worker never caches authenticated API responses", async () => {
  const worker = await read("public/admin-app/sw.js");
  assert.match(worker, /url\.pathname\.startsWith\("\/api\/"\)\) return/);
  assert.match(worker, /request\.mode === "navigate"/);
  assert.match(worker, /url\.pathname\.startsWith\("\/admin-app\/"\)/);
  assert.doesNotMatch(worker, /caches\.open\([^)]*api/i);
});
test("PWA service worker discovers the multi-entry Vite Admin HTML manifest entry", async () => {
  const worker = await read("public/admin-app/sw.js");
  assert.match(worker, /key === "src\/admin-app\/main\.jsx"/);
  assert.match(worker, /key === "admin-app\/index\.html"/);
  assert.match(worker, /source === "admin-app\/index\.html"/);
  assert.match(worker, /dynamicImports/);
});


test("offline snapshots are narrowly scoped to product catalogue, taxonomy and inventory GET routes", async () => {
  const store = await read("src/offline/adminOfflineStore.js");
  assert.match(store, /path === "\/products\/admin\/list"/);
  assert.match(store, /path === "\/products\/admin\/categories"/);
  assert.ok(store.includes("taxonomyMatch"));
  assert.ok(store.includes("fragrance-families"));
  assert.ok(store.includes("[a-f0-9]{24}"));
  assert.ok(store.includes("offlineReadProjection"));
  assert.match(store, /costPrice/);
  assert.match(store, /path === "\/inventory"/);
  assert.match(store, /path === "\/inventory\/summary"/);
  assert.match(store, /AUTH_MAX_AGE_MS = 12 \* 60 \* 60 \* 1000/);
  assert.match(store, /SNAPSHOT_MAX_AGE_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(store, /afsana:offline-auth-saved/);
  assert.match(store, /clearOfflineAccount/);
  assert.match(store, /getOfflineSyncRecords/);
  assert.match(store, /dismissOfflineMutation/);
});

test("offline catalog taxonomy snapshots contain only table fields and setup is read-only", async () => {
  const [store, tab] = await Promise.all([
    read("src/offline/adminOfflineStore.js"),
    read("admin/catalog/TaxonomyTab.jsx"),
  ]);
  const start = store.indexOf("const taxonomyMatch = path.match(");
  const end = store.indexOf("if (!/^\\/products", start);
  assert.ok(start >= 0 && end > start, "A strict taxonomy projection must be present.");
  const projection = store.slice(start, end);
  assert.match(projection, /productCount/);
  assert.match(projection, /sortOrder/);
  assert.match(projection, /isActive/);
  assert.doesNotMatch(projection, /description|image|seo|storeId|createdBy|costPrice|email|phone/);
  assert.match(tab, /Offline read-only: only previously saved catalog lists can be viewed/);
  assert.match(tab, /disabled=\{!online\}/);
  assert.match(tab, /window\.addEventListener\("offline"/);
  assert.match(tab, /Reconnect to delete catalog entries/);
  assert.match(tab, /setDrawer\(\{ open: false, item: null \}\)/);
  assert.ok(tab.includes('placeholder={`Search ${plural}…`} value={search} disabled={!online} onChange={(e) => { setSearch(e.target.value); setPage(1); }}'), "Catalog search must not accept offline changes.");
  assert.ok(tab.includes("pagination={online && pg &&"), "Uncached catalog pages must not be offered offline.");
});

test("staff account switching and sign-out clear prior offline identity, snapshots and queue", async () => {
  const [store, auth, preview] = await Promise.all([
    read("src/offline/adminOfflineStore.js"),
    read("src/auth/AuthContext.jsx"),
    read("tools/admin-pwa-preview-auth-smoke.cjs"),
  ]);
  assert.match(store, /previous\?\.accountId && previous\.accountId !== accountId/);
  assert.match(store, /removeSnapshotsForAccount\(previous\.accountId\)/);
  assert.match(store, /removeOutboxForAccount\(previous\.accountId\)/);
  assert.match(store, /export async function clearOfflineAccount/);
  assert.match(auth, /await clearOfflineAccount\(\)\.catch\(\(\) => \{\}\)/);
  assert.match(auth, /authTransitionRef = useRef\(0\)/);
  assert.match(auth, /currentAuthAccountRef = useRef\(null\)/);
  assert.match(auth, /transition !== authTransitionRef\.current/);
  assert.match(preview, /secondUsername/);
  assert.match(preview, /Account switching must remove all prior staff snapshots/);
  assert.match(preview, /Account switching must remove the prior staff outbox/);
  assert.match(preview, /Sign out must remove the saved offline identity/);
  assert.match(preview, /signing in as a second staff account deletes the previous account snapshots and outbox/);
});

test("offline fallback is account-scoped and unsupported writes remain read-only", async () => {
  const [api, auth, hook, app] = await Promise.all([
    read("src/services/api.js"),
    read("src/auth/AuthContext.jsx"),
    read("src/hooks/useApi.js"),
    read("src/admin-app/App.jsx"),
  ]);
  assert.match(api, /saveOfflineReadSnapshot/);
  assert.match(api, /loadOfflineReadSnapshot/);
  assert.match(api, /OFFLINE_READ_ONLY/);
  assert.match(api, /Offline mode is read-only/);
  assert.ok(api.indexOf("OFFLINE_READ_ONLY") < api.indexOf("const pending = !idempotencyKey"));
  assert.match(auth, /loadOfflineAuthSnapshot/);
  assert.match(auth, /clearOfflineAccount/);
  assert.match(hook, /window\.location\.pathname\.startsWith\("\/admin-app\/"\)/);
  assert.match(hook, /window\.addEventListener\("online", run\)/);
  assert.match(app, /Read-only offline cache/);
  const productDrawer = await read("admin/products/ProductFormDrawer.jsx");
  assert.match(productDrawer, /Offline read-only: saved product details are available on this device/);
  assert.match(productDrawer, /disabled=\{!online\}/);
  assert.match(productDrawer, /disabled=\{busy \|\| loading \|\| !online\}/);
});

test("the only queued offline mutation is a versioned inventory alert-level edit", async () => {
  const [store, api, sync, service, route, schema, services, drawer, auth, app] = await Promise.all([
    read("src/offline/adminOfflineStore.js"),
    read("src/services/api.js"),
    read("src/offline/adminOfflineSync.js"),
    read("services/inventoryService.js"),
    read("cloudflare/api/inventory/index.js"),
    read("validation/schemas.js"),
    read("src/services/index.js"),
    read("admin/inventory/StockAdjustDrawer.jsx"),
    read("src/auth/AuthContext.jsx"),
    read("src/admin-app/App.jsx"),
  ]);

  assert.ok(store.includes('OUTBOX_STORE = "outbox"'));
  assert.ok(store.includes('kind: "inventory.threshold"'));
  assert.ok(store.includes("expectedUpdatedAt"));
  assert.ok(store.includes("idempotencyKey: key"));
  assert.ok(store.includes("itemLabel"));
  assert.ok(store.includes("sku: String(sku || \"\")"));
  assert.ok(store.includes('["synced", "conflict", "failed"].includes(item.status)'));
  assert.ok(store.includes("MAX_PENDING_MUTATIONS_PER_ACCOUNT"));
  assert.ok(store.includes("An alert-level change for this item is already pending"));
  assert.ok(store.includes("afsana:offline-auth-saved"));
  assert.ok(store.includes("removeOutboxForAccount"));
  assert.ok(store.includes("invalidated: true"));
  assert.ok(store.includes("snapshot.invalidated"));
  assert.ok(store.includes("const storageKey = activeAccountId + \"|\" + key"));
  assert.ok(store.includes("An alert-level change for this item is already pending"));

  assert.ok(api.includes("offlineQueue === \'inventory.threshold\'"));
  assert.ok(api.includes("offlineSync = false"));
  assert.ok(api.includes("queueThreshold && !offlineSync"));
  assert.ok(api.includes("queueOfflineThreshold("));
  assert.ok(api.includes("offlineLabel"));
  assert.ok(api.includes("offlineSku"));
  assert.ok(api.includes("offlineSync = false"));
  assert.ok(api.includes("queueThreshold && !offlineSync"));
  assert.ok(api.includes("OFFLINE_READ_ONLY"));

  assert.ok(sync.includes('status: "syncing"'));
  assert.ok(sync.includes('status: "synced"'));
  assert.ok(sync.includes('status: "conflict"'));
  assert.ok(sync.includes('status: "failed"'));
  assert.ok(sync.includes("idempotencyKey: mutation.idempotencyKey"));
  assert.ok(sync.includes("expectedUpdatedAt: mutation.expectedUpdatedAt"));
  assert.ok(sync.includes("syncAttempt: true"));
  assert.ok(services.includes("offlineSync: options.syncAttempt === true"));
  assert.ok(sync.includes("syncAttempt: true"));
  assert.ok(services.includes("offlineSync: options.syncAttempt === true"));

  assert.ok(service.includes("withIdempotency("));
  assert.ok(service.includes("updatedAt: expected"));
  assert.ok(service.includes("STALE_WRITE"));
  assert.ok(service.includes("inventory.threshold_changed"));
  assert.ok(route.includes("if (body.expectedUpdatedAt)"));
  assert.ok(route.includes("req.headers[\'idempotency-key\']"));
  assert.ok(route.includes("updatedAt: i.updatedAt"));
  assert.ok(schema.includes("expectedUpdatedAt: z.coerce.date().optional()"));
  assert.ok(services.includes("offlineQueue: \'inventory.threshold\'"));
  assert.ok(drawer.includes("expectedUpdatedAt: item.updatedAt"));
  assert.ok(drawer.includes("Pending Sync"));
  assert.ok(drawer.includes("itemLabel:"));
  assert.ok(drawer.includes("sku: item.sku"));
  assert.ok(app.includes("Review changes"));
  assert.ok(app.includes("dismissOfflineMutation"));
  assert.ok(app.includes("afsana-pwa-sync-details"));
  assert.ok(auth.includes("syncPendingOfflineMutations(accountId)"));
  assert.ok(auth.includes("invalidateOfflineAuthSnapshot"));
  assert.ok(app.includes("Pending Sync"));
  assert.ok(app.includes("Conflict"));
});

test("offline product detail caches a safe projection and the existing editor becomes read-only", async () => {
  const [store, drawer] = await Promise.all([
    read("src/offline/adminOfflineStore.js"),
    read("admin/products/ProductFormDrawer.jsx"),
  ]);
  assert.match(store, /\[a-f0-9\]\{24\}/);
  const start = store.indexOf("function offlineReadProjection(");
  const end = store.indexOf("export function setActiveOfflineUser", start);
  assert.ok(start >= 0 && end > start, "Product detail projection must be present.");
  const projection = store.slice(start, end);
  assert.doesNotMatch(projection, /costPrice|createdBy|storeId|seo|tags|profile/);
  assert.match(projection, /shortDescription/);
  assert.match(projection, /collectionIds/);
  assert.match(projection, /current: Number\(variant\?\.stock\?\.current/);
  assert.match(drawer, /Offline read-only: saved product details are available on this device/);
  assert.match(drawer, /<fieldset disabled=\{!online\}/);
  assert.match(drawer, /disabled=\{busy \|\| loading \|\| !online\}/);
});
