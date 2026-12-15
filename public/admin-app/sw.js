const SHELL_CACHE = "afsana-admin-pwa-shell-v1";
const ASSET_CACHE = "afsana-admin-pwa-assets-v1";
const SHELL_URL = "/admin-app/";
const BUILD_MANIFEST_URL = "/admin-app-build-manifest.json";
const CACHE_PREFIX = "afsana-admin-pwa-";

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const shellCache = await caches.open(SHELL_CACHE);
    await shellCache.add(new Request(SHELL_URL, { cache: "reload" }));
    await precacheAdminAssets();
    await self.skipWaiting();
  })());
});

async function precacheAdminAssets() {
  const response = await fetch(BUILD_MANIFEST_URL, { cache: "no-store" });
  if (!response.ok) return;
  const manifest = await response.json();
  // With multiple HTML inputs, Vite may expose the Admin entry under the
  // HTML input key ("admin-app/index.html") instead of the source JSX key.
  // Accept either manifest representation, but never select the storefront entry.
  const entry = Object.entries(manifest).find(([key, item]) => {
    const source = String(item.src || key);
    return key === "src/admin-app/main.jsx" ||
      (item.isEntry && source === "src/admin-app/main.jsx") ||
      key === "admin-app/index.html" ||
      (item.isEntry && source === "admin-app/index.html");
  });
  if (!entry) return;

  const paths = new Set();
  const visited = new Set();
  const visit = (key) => {
    if (!key || visited.has(key) || !manifest[key]) return;
    visited.add(key);
    const item = manifest[key];
    if (item.file) paths.add(item.file);
    (item.css || []).forEach((file) => paths.add(file));
    (item.assets || []).forEach((file) => paths.add(file));
    [...(item.imports || []), ...(item.dynamicImports || [])].forEach(visit);
  };
  visit(entry[0]);

  const cache = await caches.open(ASSET_CACHE);
  await Promise.allSettled([...paths].map(async (path) => {
    const url = new URL(path, self.location.origin).href;
    const assetResponse = await fetch(url, { cache: "reload" });
    if (assetResponse.ok && assetResponse.type === "basic") {
      await cache.put(url, assetResponse);
    }
  }));
}

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && ![SHELL_CACHE, ASSET_CACHE].includes(key))
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API calls or persist authenticated business data in CacheStorage.
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate" && url.pathname.startsWith("/admin-app/")) {
    event.respondWith((async () => {
      const cached = await caches.match(SHELL_URL);
      try {
        return await fetch(request);
      } catch {
        return cached || Response.error();
      }
    })());
    return;
  }

  if (["script", "style", "font"].includes(request.destination) && url.pathname.startsWith("/assets/")) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSET_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === "basic") await cache.put(request, response.clone());
      return response;
    })());
  }
});
