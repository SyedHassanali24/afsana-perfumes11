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


test("offline snapshots are narrowly scoped to catalogue and inventory GET routes", async () => {
  const store = await read("src/offline/adminOfflineStore.js");
  assert.match(store, /path === "\/products\/admin\/list"/);
  assert.match(store, /path === "\/products\/admin\/categories"/);
  assert.match(store, /path === "\/inventory"/);
  assert.match(store, /path === "\/inventory\/summary"/);
  assert.match(store, /AUTH_MAX_AGE_MS = 12 \* 60 \* 60 \* 1000/);
  assert.match(store, /SNAPSHOT_MAX_AGE_MS = 7 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(store, /afsana:offline-auth-saved/);
  assert.match(store, /clearOfflineAccount/);
});

test("offline fallback is account-scoped, read-only and does not replay writes", async () => {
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
});
