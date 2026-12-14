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
