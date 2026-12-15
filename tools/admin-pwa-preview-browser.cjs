const { chromium } = require("playwright");

async function main() {
  const base = process.env.PREVIEW_URL;
  if (!base || !/^https:\/\/[a-z0-9-]+-afsana-perfumes11\.eastwala12\.workers\.dev$/i.test(base)) {
    throw new Error("PREVIEW_URL must be the unique isolated AFSANA Preview Worker hostname.");
  }

  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    for (const viewport of [
      { name: "desktop", width: 1440, height: 1000 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        serviceWorkers: "allow",
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => failures.push({ viewport: viewport.name, message: error.message }));

      const response = await page.goto(`${base}/admin-app/`, { waitUntil: "domcontentloaded", timeout: 60000 });
      if (!response || response.status() >= 400) {
        throw new Error(`${viewport.name}: /admin-app/ returned HTTP ${response?.status() ?? "no response"}`);
      }
      if (!/AFSANA Admin/i.test(await page.title())) throw new Error(`${viewport.name}: wrong Admin document title.`);
      await page.locator("#root").waitFor({ state: "attached", timeout: 15000 });
      await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 20000 }).catch(async () => {
        await page.evaluate(() => navigator.serviceWorker?.ready);
        await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), null, { timeout: 15000 });
      });

      const onlineChecks = await page.evaluate(async () => {
        const manifestLink = document.querySelector('link[rel="manifest"]')?.href;
        const manifestResponse = manifestLink ? await fetch(manifestLink) : null;
        const manifest = manifestResponse?.ok ? await manifestResponse.json() : null;
        const keys = await caches.keys();
        const shellCache = await caches.open("afsana-admin-pwa-shell-v1");
        const assetCache = await caches.open("afsana-admin-pwa-assets-v1");
        const shell = await shellCache.match("/admin-app/");
        const assets = await assetCache.keys();
        return {
          manifestStatus: manifestResponse?.status || 0,
          manifestScope: manifest?.scope || "",
          startUrl: manifest?.start_url || "",
          shellCached: Boolean(shell),
          assetCount: assets.length,
          cacheNames: keys,
        };
      });
      if (onlineChecks.manifestStatus !== 200 || onlineChecks.manifestScope !== "/admin-app/" || !onlineChecks.startUrl.startsWith("/admin-app/")) {
        throw new Error(`${viewport.name}: PWA manifest scope/start URL verification failed: ${JSON.stringify(onlineChecks)}`);
      }
      if (!onlineChecks.shellCached || onlineChecks.assetCount < 1) {
        throw new Error(`${viewport.name}: Admin PWA shell or build assets were not cached: ${JSON.stringify(onlineChecks)}`);
      }
      if (onlineChecks.cacheNames.some((name) => /api|auth|session/i.test(name))) {
        throw new Error(`${viewport.name}: unexpected API/auth cache detected.`);
      }

      await context.setOffline(true);
      const offlineResponse = await page.goto(`${base}/admin-app/`, { waitUntil: "domcontentloaded", timeout: 30000 });
      if (!offlineResponse || offlineResponse.status() >= 400) {
        throw new Error(`${viewport.name}: app shell did not return while offline.`);
      }
      await page.locator("#root > *").first().waitFor({ state: "attached", timeout: 15000 });
      const offlineText = (await page.locator("body").innerText()).trim();
      if (offlineText.length < 20) throw new Error(`${viewport.name}: offline Admin shell rendered no useful content.`);
      const layout = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
      }));
      if (layout.scrollWidth > layout.width + 2) {
        throw new Error(`${viewport.name}: horizontal overflow (${layout.scrollWidth}px > ${layout.width}px).`);
      }
      await page.screenshot({ path: `artifacts/admin-pwa-${viewport.name}-offline.png`, fullPage: true });
      console.log(`PASS: ${viewport.name} Admin PWA manifest, scoped caches, offline shell and responsive width.`);
      await context.close();
    }
    if (failures.length) throw new Error(`Browser runtime errors: ${JSON.stringify(failures)}`);
    console.log("PASS: Admin PWA offline shell smoke test completed without uncaught browser errors.");
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});