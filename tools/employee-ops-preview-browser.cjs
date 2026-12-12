const { chromium } = require('playwright');

async function main() {
  const base = process.env.PREVIEW_URL;
  if (!base || !/^https:\/\/[a-z0-9-]+-afsana-perfumes11\.eastwala12\.workers\.dev$/i.test(base)) {
    throw new Error('PREVIEW_URL must be the unique isolated AFSANA Preview Worker hostname.');
  }
  
  const errors = [];
  const browser = await chromium.launch({ headless: true });
  try {
    for (const viewport of [
      { name: 'desktop', width: 1440, height: 1000 },
      { name: 'mobile', width: 390, height: 844 }
    ]) {
      const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
      page.on('pageerror', error => errors.push({ viewport: viewport.name, message: error.message }));
      const response = await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (!response || response.status() >= 400) {
        throw new Error(`${viewport.name}: storefront returned HTTP ${response?.status() ?? 'no response'}`);
      }
      await page.locator('#root').waitFor({ state: 'attached', timeout: 15000 });
      await page.waitForTimeout(2500);
      const title = await page.title();
      const bodyText = (await page.locator('body').innerText()).trim();
      if (!title || !/AFSANA/i.test(title)) throw new Error(`${viewport.name}: missing AFSANA document title`);
      if (bodyText.length < 30) throw new Error(`${viewport.name}: application rendered too little visible content`);
      const layout = await page.evaluate(() => ({
        viewportWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        rootChildren: document.querySelector('#root')?.children.length || 0
      }));
      if (layout.rootChildren < 1) throw new Error(`${viewport.name}: React root is empty`);
      if (layout.scrollWidth > layout.viewportWidth + 2) {
        throw new Error(`${viewport.name}: horizontal overflow (${layout.scrollWidth}px > ${layout.viewportWidth}px)`);
      }
      await page.screenshot({ path: `artifacts/employee-ops-${viewport.name}.png`, fullPage: true });
      console.log(`PASS: ${viewport.name} render, title, content, and horizontal-overflow checks.`);
      await page.close();
    }
    if (errors.length) throw new Error(`Browser runtime errors: ${JSON.stringify(errors)}`);
    console.log('PASS: no uncaught browser page errors.');
  } finally {
    await browser.close();
  }
  
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
