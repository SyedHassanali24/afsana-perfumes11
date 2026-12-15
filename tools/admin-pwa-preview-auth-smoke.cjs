'use strict';

(async () => {
  // Authenticated Admin PWA acceptance test. All test identities and catalog
  // records are disposable and are created only in afsana_preview_employee_ops.
  const assert = require('node:assert/strict');
  const crypto = require('node:crypto');
  const bcrypt = require('bcryptjs');
  const mongoose = require('mongoose');
  const { chromium } = require('playwright');
  const models = require('../database/models');

  const baseUrl = String(process.env.PREVIEW_URL || '').replace(/\/$/, '');
  const mongoUri = process.env.MONGODB_URI;
  const database = process.env.MONGODB_DB_NAME || '';
  if (!/^https:\/\/[a-f0-9]{8}-afsana-perfumes11\.eastwala12\.workers\.dev$/i.test(baseUrl)) {
    throw new Error('Refusing authenticated Admin PWA test outside a unique AFSANA Preview Worker.');
  }
  if (!mongoUri) throw new Error('MONGODB_URI is required for the isolated Admin PWA test.');
  if (database !== 'afsana_preview_employee_ops') {
    throw new Error('Refusing to run Admin PWA test against a database other than afsana_preview_employee_ops.');
  }

  const suffix = crypto.randomBytes(6).toString('hex');
  const ownerUsername = 'preview.pwa.' + suffix;
  const ownerEmail = ownerUsername + '@example.invalid';
  const ownerPassword = 'Preview-PWA-' + crypto.randomBytes(18).toString('base64url') + '9A';
  const deviceId = 'preview-pwa-device-' + crypto.randomBytes(24).toString('hex');
  const secondUsername = 'preview.pwa.second.' + suffix;
  const secondEmail = secondUsername + '@example.invalid';
  const secondPassword = 'Preview-PWA-Second-' + crypto.randomBytes(18).toString('base64url') + '9B';
  const secondDeviceId = 'preview-pwa-second-device-' + crypto.randomBytes(24).toString('hex');
  const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
  const productPrefix = 'AFSANA Admin PWA Preview ' + suffix;
  const productNames = [productPrefix + ' A', productPrefix + ' B'];
  const categoryName = 'AFSANA Admin PWA Preview Category ' + suffix;
  const variantSkus = ['PWA-PREVIEW-' + suffix + '-VA', 'PWA-PREVIEW-' + suffix + '-VB'];
  const productIds = [];
  const variantIds = [];
  let categoryId;
  let ownerUserId;
  let ownerStaffId;
  let secondUserId;
  let secondStaffId;
  let cookie = '';
  let browser;

  async function request(path, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { accept: 'application/json' };
    if (cookie) headers.cookie = cookie;
    if (method !== 'GET' && method !== 'HEAD') headers['x-requested-with'] = 'afsana';
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
    const response = await fetch(baseUrl + path, {
      method,
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    const data = await response.json().catch(() => ({}));
    return { status: response.status, data, headers: response.headers };
  }

  async function readOutbox(page, accountId) {
    return page.evaluate(async (id) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('afsana-admin-offline-v1', 2);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error || new Error('Could not open Admin PWA offline store.'));
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('outbox', 'readonly');
          const get = tx.objectStore('outbox').getAll();
          get.onsuccess = () => resolve((get.result || []).filter((item) => item.accountId === id));
          get.onerror = () => reject(get.error || new Error('Could not read Admin PWA sync queue.'));
          tx.onerror = () => reject(tx.error || new Error('Admin PWA sync queue read failed.'));
        });
      } finally {
        db.close();
      }
    }, String(accountId));
  }

  async function readProductSnapshot(page, accountId, productId) {
    return page.evaluate(async ({ accountId: id, productId: product }) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('afsana-admin-offline-v1', 2);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error || new Error('Could not open Admin PWA offline store.'));
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('snapshots', 'readonly');
          const get = tx.objectStore('snapshots').get(id + '|/products/admin/' + product);
          get.onsuccess = () => resolve(get.result || null);
          get.onerror = () => reject(get.error || new Error('Could not read cached product details.'));
          tx.onerror = () => reject(tx.error || new Error('Product detail snapshot read failed.'));
        });
      } finally {
        db.close();
      }
    }, { accountId: String(accountId), productId: String(productId) });
  }

  async function readOfflineState(page) {
    return page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('afsana-admin-offline-v1', 2);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error || new Error('Could not open Admin PWA offline store.'));
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(['meta', 'snapshots', 'outbox'], 'readonly');
          const auth = tx.objectStore('meta').get('last-auth');
          const snapshots = tx.objectStore('snapshots').getAll();
          const outbox = tx.objectStore('outbox').getAll();
          let authRecord = null;
          let snapshotRecords = [];
          let outboxRecords = [];
          auth.onsuccess = () => { authRecord = auth.result || null; };
          snapshots.onsuccess = () => { snapshotRecords = (snapshots.result || []).map((item) => ({ accountId: item.accountId, pathname: item.pathname, key: item.key })); };
          outbox.onsuccess = () => { outboxRecords = (outbox.result || []).map((item) => ({ accountId: item.accountId, status: item.status, key: item.key })); };
          tx.oncomplete = () => resolve({ auth: authRecord ? { accountId: authRecord.accountId, invalidated: !!authRecord.invalidated } : null, snapshots: snapshotRecords, outbox: outboxRecords });
          tx.onerror = () => reject(tx.error || new Error('Could not read Admin PWA account storage.'));
          tx.onabort = () => reject(tx.error || new Error('Admin PWA account storage read was aborted.'));
        });
      } finally {
        db.close();
      }
    });
  }

  async function readTaxonomySnapshot(page, accountId, itemName) {
    return page.evaluate(async ({ accountId: id, name }) => {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('afsana-admin-offline-v1', 2);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error || new Error('Could not open Admin PWA offline store.'));
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('snapshots', 'readonly');
          const get = tx.objectStore('snapshots').getAll();
          get.onsuccess = () => resolve((get.result || []).find((item) =>
            item.accountId === id &&
            item.pathname === '/taxonomy/categories' &&
            Array.isArray(item.data?.items) &&
            item.data.items.some((entry) => entry.name === name)
          ) || null);
          get.onerror = () => reject(get.error || new Error('Could not read cached taxonomy details.'));
          tx.onerror = () => reject(tx.error || new Error('Taxonomy snapshot read failed.'));
        });
      } finally {
        db.close();
      }
    }, { accountId: String(accountId), name: String(itemName) });
  }

  async function cleanup() {
    if (browser) await browser.close().catch(() => {});
    if (variantIds.length) {
      await models.Inventory.deleteMany({ variantId: { $in: variantIds } }).catch(() => {});
      await models.ProductVariant.deleteMany({ _id: { $in: variantIds } }).catch(() => {});
    }
    if (productIds.length) await models.Product.deleteMany({ _id: { $in: productIds } }).catch(() => {});
    if (categoryId) await models.Category.deleteOne({ _id: categoryId }).catch(() => {});
    if (ownerUserId) {
      await models.Session.deleteMany({ userId: ownerUserId }).catch(() => {});
      await models.User.updateOne(
        { _id: ownerUserId },
        { $set: { status: 'Disabled', trustedDevices: [] }, $inc: { authVersion: 1 } },
      ).catch(() => {});
    }
    if (ownerStaffId) {
      await models.Staff.updateOne({ _id: ownerStaffId }, { $set: { status: 'Disabled' } }).catch(() => {});
    }
    if (secondUserId) {
      await models.Session.deleteMany({ userId: secondUserId }).catch(() => {});
      await models.User.updateOne(
        { _id: secondUserId },
        { $set: { status: 'Disabled', trustedDevices: [] }, $inc: { authVersion: 1 } },
      ).catch(() => {});
    }
    if (secondStaffId) {
      await models.Staff.updateOne({ _id: secondStaffId }, { $set: { status: 'Disabled' } }).catch(() => {});
    }
  }

  try {
    await mongoose.connect(mongoUri, { dbName: database, serverSelectionTimeoutMS: 15000 });

    const ownerRole = await models.Role.findOne({ key: 'owner', isDeleted: false });
    assert.ok(ownerRole && ownerRole.isUnrestricted, 'Unrestricted Owner role must exist in isolated staging.');

    const owner = await models.User.create({
      kind: 'staff',
      email: ownerEmail,
      username: ownerUsername,
      passwordHash: await bcrypt.hash(ownerPassword, 12),
      status: 'Active',
      mustChangePassword: false,
      storeId: 'main',
      trustedDevices: [{
        tokenHash: sha256(deviceId),
        label: 'Disposable Admin PWA Preview browser',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      }],
    });
    ownerUserId = owner._id;

    const staff = await models.Staff.create({
      userId: ownerUserId,
      name: 'AFSANA Preview Admin PWA Owner',
      roleId: ownerRole._id,
      status: 'Active',
      workingHours: { enabled: false },
      storeId: 'main',
    });
    ownerStaffId = staff._id;

    const login = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: ownerUsername,
        password: ownerPassword,
        deviceId,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      },
    });
    assert.equal(login.status, 200, 'Disposable Owner login must succeed.');
    assert.equal(login.data?.success, true, 'Disposable Owner login response must be successful.');
    assert.equal(login.data?.requiresTwoFactor, undefined, 'The preview device must be trusted for this temporary Owner.');
    cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, /^afsana_staff=/, 'Preview login must issue the existing staff session cookie.');

    const me = await request('/api/auth/me');
    assert.equal(me.status, 200, 'Authenticated /api/auth/me must succeed.');
    assert.equal(me.data?.user?.role?.key, 'owner', 'Preview session must resolve as Owner.');
    const accountId = String(me.data.user.id || ownerUserId);

    // Create two isolated stock rows so the test never touches an existing item.
    const category = await models.Category.create({
      name: categoryName,
      slug: 'afsana-preview-pwa-' + suffix,
      description: 'Preview-only description that must not be stored offline.',
      image: { url: 'https://example.invalid/preview-taxonomy-image.jpg' },
      seo: { title: 'Preview-only SEO metadata that must not be stored offline.' },
      storeId: 'main',
    });
    categoryId = category._id;

    const initialUpdatedAt = [];
    for (let index = 0; index < 2; index += 1) {
      const product = await models.Product.create({
        name: productNames[index],
        slug: 'afsana-preview-pwa-' + suffix + '-' + (index === 0 ? 'a' : 'b'),
        sku: 'PWA-PREVIEW-' + suffix + '-' + (index === 0 ? 'A' : 'B'),
        categoryId,
        status: 'Draft',
        content: { shortDescription: 'Preview-only offline product detail.' },
        fragrance: { gender: 'Unisex', concentration: 'Extrait' },
        notes: { top: ['Bergamot'], heart: ['Rose'], base: ['Oud'] },
        createdBy: ownerUserId,
        seo: { title: 'Preview-only internal SEO title' },
        storeId: 'main',
      });
      productIds.push(product._id);

      const variant = await models.ProductVariant.create({
        productId: product._id,
        sku: variantSkus[index],
        label: 'Preview 50 ml',
        sizeMl: 50,
        price: 0,
        costPrice: 1234,
        isActive: true,
        storeId: 'main',
      });
      variantIds.push(variant._id);

      const inventory = await models.Inventory.create({
        variantId: variant._id,
        productId: product._id,
        current: 8,
        reserved: 0,
        damaged: 0,
        incoming: 0,
        lowStockThreshold: 2,
        storeId: 'main',
      });
      initialUpdatedAt.push(inventory.updatedAt.toISOString());
    }

    const inventoryRead = await request('/api/inventory?q=' + encodeURIComponent(productPrefix) + '&limit=20');
    assert.equal(inventoryRead.status, 200, 'Authenticated Owner must read the temporary inventory rows.');
    assert.equal((inventoryRead.data.items || []).length, 2, 'Both isolated test inventory rows must be visible.');

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      deviceScaleFactor: 1,
      serviceWorkers: 'allow',
    });
    await context.addCookies([{
      name: 'afsana_staff',
      value: cookie.slice('afsana_staff='.length),
      url: baseUrl,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);

    const page = await context.newPage();
    const pageErrors = [];
    const syncObservations = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    page.on('response', (response) => {
      const url = response.url();
      if (url.includes('/api/inventory/') && url.includes('/threshold')) {
        syncObservations.push({ kind: 'response', status: response.status(), url });
      }
    });
    page.on('requestfailed', (request) => {
      const url = request.url();
      if (url.includes('/api/inventory/') && url.includes('/threshold')) {
        syncObservations.push({ kind: 'requestfailed', error: request.failure()?.errorText || 'unknown', url });
      }
    });
    const response = await page.goto(baseUrl + '/admin-app/#/admin/inventory', {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    assert.ok(response && response.status() < 400, 'Authenticated Admin PWA route must load.');
    await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ state: 'visible', timeout: 25000 });
    await page.getByText(productNames[0], { exact: false }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByText(productNames[1], { exact: false }).waitFor({ state: 'visible', timeout: 20000 });
    console.log('PASS: disposable Owner session opens the real Admin PWA Inventory screen and reads authenticated staging data.');

    // Product detail is an approved non-personal read, but its raw API response
    // includes costPrice, creator IDs and additional internal metadata. Verify
    // the browser persists only a minimal projection before testing offline view.
    await page.goto(baseUrl + '/admin-app/#/admin/products', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Products', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('button', { name: 'Edit ' + productNames[0], exact: true }).click();
    await page.getByLabel('Product name').waitFor({ state: 'visible', timeout: 15000 });
    assert.equal(await page.getByLabel('Product name').inputValue(), productNames[0], 'Online product detail must load into the existing drawer.');
    let detailSnapshot = null;
    const detailDeadline = Date.now() + 10000;
    while (!detailSnapshot && Date.now() < detailDeadline) {
      detailSnapshot = await readProductSnapshot(page, accountId, productIds[0]);
      if (!detailSnapshot) await page.waitForTimeout(200);
    }
    assert.ok(detailSnapshot, 'Authorized product detail must be saved as an account-scoped offline snapshot.');
    assert.equal(detailSnapshot.data.product?.name, productNames[0], 'Cached detail must retain the product name needed by the read-only form.');
    assert.equal(detailSnapshot.data.variants[0]?.costPrice, undefined, 'Cached detail must never retain privileged variant costPrice.');
    assert.equal(detailSnapshot.data.product?.createdBy, undefined, 'Cached detail must not retain creator identity.');
    assert.equal(detailSnapshot.data.product?.seo, undefined, 'Cached detail must omit internal SEO metadata.');
    assert.equal(detailSnapshot.data.variants[0]?.stock?.storeId, undefined, 'Cached inventory projection must omit internal store identifiers.');
    assert.equal(detailSnapshot.data.variants[0]?.price, 0, 'Cached detail should retain the displayed selling price.');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    // Catalog taxonomy responses contain copy, images and SEO data. The local
    // snapshot must retain only the fields used by its table and remain read-only.
    await page.goto(baseUrl + '/admin-app/#/admin/catalog', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Catalog setup', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('tab', { name: 'Categories', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText(categoryName, { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    let taxonomySnapshot = null;
    const taxonomyDeadline = Date.now() + 10000;
    while (!taxonomySnapshot && Date.now() < taxonomyDeadline) {
      taxonomySnapshot = await readTaxonomySnapshot(page, accountId, categoryName);
      if (!taxonomySnapshot) await page.waitForTimeout(200);
    }
    assert.ok(taxonomySnapshot, 'The authorized category list must be saved as an account-scoped offline snapshot.');
    const cachedCategory = taxonomySnapshot.data.items.find((item) => item.name === categoryName);
    assert.deepEqual(
      Object.keys(cachedCategory).sort(),
      ['id', 'name', 'slug', 'parentId', 'productCount', 'sortOrder', 'isActive'].sort(),
      'Offline category entries must contain only the catalog table fields.',
    );
    assert.equal(taxonomySnapshot.data.pagination?.page, 1, 'Cached category pagination must remain available.');
    await context.setOffline(true);
    await page.goto(baseUrl + '/admin-app/#/admin/catalog', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Catalog setup', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByText(categoryName, { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('Offline read-only: only previously saved catalog lists can be viewed. Reconnect to add, edit or delete entries.', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.getByPlaceholder('Search categories…').isDisabled(), true, 'Catalog search must be disabled offline to avoid uncached queries.');
    assert.equal(await page.getByRole('button', { name: 'Add category', exact: true }).isDisabled(), true, 'Catalog create must be disabled offline.');
    assert.equal(await page.getByRole('button', { name: 'Edit ' + categoryName, exact: true }).isDisabled(), true, 'Catalog edit must be disabled offline.');
    assert.equal(await page.getByRole('button', { name: 'Delete ' + categoryName, exact: true }).isDisabled(), true, 'Catalog delete must be disabled offline.');
    await page.goto(baseUrl + '/admin-app/#/admin/products', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Products', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByRole('button', { name: 'Edit ' + productNames[0], exact: true }).click();
    await page.getByText('Offline read-only: saved product details are available on this device. Reconnect to edit, change prices or upload pictures.', { exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    const productNameInput = page.getByLabel('Product name');
    let offlineProductName = '';
    const productNameDeadline = Date.now() + 10000;
    while (Date.now() < productNameDeadline) {
      offlineProductName = await productNameInput.inputValue().catch(() => '');
      if (offlineProductName === productNames[0]) break;
      await page.waitForTimeout(200);
    }
    if (offlineProductName !== productNames[0]) {
      const diagnostic = await page.evaluate(() => ({
        online: navigator.onLine,
        alerts: Array.from(document.querySelectorAll('[role="alert"]')).map((node) => node.textContent?.trim()).filter(Boolean),
        inputs: Array.from(document.querySelectorAll('input')).map((input) => ({ value: input.value, disabled: input.disabled, label: input.getAttribute('aria-label') || input.labels?.[0]?.textContent?.trim() || '' })).slice(0, 8),
      }));
      const saved = await readProductSnapshot(page, accountId, productIds[0]);
      console.log('Offline product drawer diagnostics:', JSON.stringify({
        navigatorOnline: diagnostic.online,
        inputValue: offlineProductName,
        snapshotProductName: saved?.data?.product?.name || null,
        snapshotPath: saved?.pathname || null,
        alerts: diagnostic.alerts,
        inputs: diagnostic.inputs,
      }));
    }
    assert.equal(offlineProductName, productNames[0], 'Sanitized product detail must render after offline navigation.');
    assert.equal(await page.getByLabel('Product name').isDisabled(), true, 'Product fields must be disabled offline.');
    assert.equal(await page.getByRole('button', { name: 'Save changes', exact: true }).isDisabled(), true, 'Product save must be disabled offline.');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.goto(baseUrl + '/admin-app/#/admin/inventory', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByText(productNames[0], { exact: false }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText(productNames[1], { exact: false }).waitFor({ state: 'visible', timeout: 15000 });
    await context.setOffline(false);

    console.log('PASS: catalog taxonomy snapshots retain only display fields and omit description, image and SEO metadata.');
    console.log('PASS: cached catalog lists render offline with Add, Edit and Delete disabled.');
    console.log('PASS: product detail snapshot stores only the safe read-only projection; cost price and internal metadata are omitted.');
    console.log('PASS: cached product details render offline with all editing controls disabled.');

    // Queue the first change while offline; it must later commit exactly once.
    const rowA = page.getByRole('row').filter({ hasText: productNames[0] });
    await rowA.getByRole('button', { name: 'Manage', exact: true }).click();
    await page.getByLabel('Low-stock alert level').fill('7');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Alert level saved on this device. Pending Sync.', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('button', { name: 'Review changes (1)', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByRole('button', { name: 'Review changes (1)', exact: true }).click();
    await page.locator('.afsana-pwa-sync-item').filter({ hasText: productNames[0] }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('SKU ' + variantSkus[0], { exact: false }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('Pending Sync', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Dismiss', exact: true }).count(), 0, 'Pending queue items must not expose a dismiss action.');
    const closeButton = page.getByRole('button', { name: 'Close', exact: true });
    await closeButton.last().click();

    // Queue a second change, then deliberately advance its server version while
    // the browser is offline. Reconnect must mark this one Conflict, never overwrite.
    const rowB = page.getByRole('row').filter({ hasText: productNames[1] });
    await rowB.getByRole('button', { name: 'Manage', exact: true }).click();
    await page.getByLabel('Low-stock alert level').fill('6');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Alert level saved on this device. Pending Sync.', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('.afsana-pwa-sync-item').filter({ hasText: productNames[1] }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('SKU ' + variantSkus[1], { exact: false }).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.getByRole('button', { name: 'Dismiss', exact: true }).count(), 0, 'Neither pending queue item may be dismissed.');

    const external = await request('/api/inventory/' + variantIds[1] + '/threshold', {
      method: 'PATCH',
      body: { lowStockThreshold: 9, expectedUpdatedAt: initialUpdatedAt[1] },
      idempotencyKey: 'pwa-preview-conflict-' + suffix,
    });
    assert.equal(external.status, 200, 'The isolated concurrent version change must commit before reconnect.');

    const pending = await readOutbox(page, accountId);
    assert.equal(pending.filter((item) => item.status === 'pending').length, 2, 'Both edits must be stored locally as Pending Sync.');

    await context.setOffline(false);
    const browserOnline = await page.evaluate(() => navigator.onLine);
    assert.equal(browserOnline, true, 'The browser must be online before attempting queued sync.');
    // Explicitly dispatch the browser event as well as restoring the network;
    // AuthContext refreshes the staff session and resumes the account-bound queue.
    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    const syncDeadline = Date.now() + 25000;
    let finalQueue = [];
    while (Date.now() < syncDeadline) {
      finalQueue = await readOutbox(page, accountId);
      const a = finalQueue.find((item) => item.variantId === String(variantIds[0]));
      const b = finalQueue.find((item) => item.variantId === String(variantIds[1]));
      if (a?.status === 'synced' && b?.status === 'conflict') break;
      await page.waitForTimeout(500);
    }
    finalQueue = await readOutbox(page, accountId);
    const syncedA = finalQueue.find((item) => item.variantId === String(variantIds[0]));
    const conflictB = finalQueue.find((item) => item.variantId === String(variantIds[1]));
    console.log('Admin PWA reconnect diagnostics:', JSON.stringify({
      browserOnline,
      queue: finalQueue.map((item) => ({
        variantId: item.variantId,
        status: item.status,
        error: item.error || '',
      })),
      syncObservations,
    }));
    assert.equal(syncedA?.status, 'synced',
      'First offline threshold change must sync. Queue: ' + JSON.stringify(syncedA || null) +
      '; requests: ' + JSON.stringify(syncObservations));
    assert.equal(conflictB?.status, 'conflict',
      'Stale offline threshold change must be Conflict. Queue: ' + JSON.stringify(conflictB || null) +
      '; requests: ' + JSON.stringify(syncObservations));
    await page.getByText(/Conflict: 1 inventory change/).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('Synced', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('Conflict', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await page.getByText('The server value changed; this queued level was not applied. Check the current value in Inventory.', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    const conflictQueueItem = page.locator('.afsana-pwa-sync-item').filter({ hasText: productNames[1] });
    await conflictQueueItem.getByRole('link', { name: 'Inventory', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    await conflictQueueItem.getByRole('button', { name: 'Dismiss', exact: true }).waitFor({ state: 'visible', timeout: 10000 });

    const finalRead = await request('/api/inventory?q=' + encodeURIComponent(productPrefix) + '&limit=20');
    assert.equal(finalRead.status, 200, 'Inventory must remain readable after the offline sync attempt.');
    const finalA = (finalRead.data.items || []).find((item) => String(item.variantId) === String(variantIds[0]));
    const finalB = (finalRead.data.items || []).find((item) => String(item.variantId) === String(variantIds[1]));
    assert.equal(finalA?.lowStockThreshold, 7, 'Successful offline change must persist on the server.');
    assert.equal(finalB?.lowStockThreshold, 9, 'Conflict must preserve the newer server value.');

    await conflictQueueItem.getByRole('button', { name: 'Dismiss', exact: true }).click();
    const afterDismiss = await readOutbox(page, accountId);
    assert.ok(!afterDismiss.some((item) => item.variantId === String(variantIds[1])), 'Dismissing a terminal conflict removes only that local queue record.');

    // Reload offline to prove the authenticated identity and inventory snapshot
    // restore from the account-scoped IndexedDB cache without using API cache storage.
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ state: 'visible', timeout: 25000 });
    await page.getByText(productNames[0], { exact: false }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByText(productNames[1], { exact: false }).waitFor({ state: 'visible', timeout: 20000 });
    await page.getByText('You are offline', { exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(pageErrors.length, 0, 'Authenticated Admin PWA must not produce uncaught browser errors.');

    await page.screenshot({ path: 'artifacts/admin-pwa-authenticated-inventory-offline.png', fullPage: true });

    // Switch to a second disposable staging Owner through the real login flow.
    // Successful authentication must remove the previous staff account's local
    // snapshots and resolved outbox records before the new identity is stored.
    const secondOwner = await models.User.create({
      kind: 'staff',
      email: secondEmail,
      username: secondUsername,
      passwordHash: await bcrypt.hash(secondPassword, 12),
      status: 'Active',
      mustChangePassword: false,
      storeId: 'main',
      trustedDevices: [{
        tokenHash: sha256(secondDeviceId),
        label: 'Disposable second Admin PWA Preview browser',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      }],
    });
    secondUserId = secondOwner._id;
    const secondStaff = await models.Staff.create({
      userId: secondUserId,
      name: 'AFSANA Preview Admin PWA Second Owner',
      roleId: ownerRole._id,
      status: 'Active',
      workingHours: { enabled: false },
      storeId: 'main',
    });
    secondStaffId = secondStaff._id;

    const secondLogin = await request('/api/auth/login', {
      method: 'POST',
      body: {
        email: secondUsername,
        password: secondPassword,
        deviceId: secondDeviceId,
        turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX',
      },
    });
    assert.equal(secondLogin.status, 200, 'Second disposable staging Owner login must succeed.');
    assert.equal(secondLogin.data?.requiresTwoFactor, undefined, 'Second preview device must be trusted.');
    cookie = (secondLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.match(cookie, /^afsana_staff=/, 'Second Owner login must issue the existing staff session cookie.');
    const secondMe = await request('/api/auth/me');
    assert.equal(secondMe.status, 200, 'Second authenticated /api/auth/me must succeed.');
    const secondAccountId = String(secondMe.data.user.id || secondUserId);
    assert.notEqual(secondAccountId, accountId, 'The second disposable Owner must have a different account ID.');

    await context.addCookies([{
      name: 'afsana_staff',
      value: cookie.slice('afsana_staff='.length),
      url: baseUrl,
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    }]);
    await context.setOffline(false);
    await page.goto(baseUrl + '/admin-app/#/admin/inventory', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.getByRole('heading', { name: 'Inventory', exact: true }).waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(
      (expected) => document.querySelector('.admin-profile-name')?.textContent?.trim() === expected,
      'AFSANA Preview Admin PWA Second Owner',
      { timeout: 20000 },
    );

    let switchedStorage = null;
    const switchDeadline = Date.now() + 15000;
    while (Date.now() < switchDeadline) {
      switchedStorage = await readOfflineState(page);
      const oldSnapshots = switchedStorage.snapshots.filter((item) => item.accountId === accountId);
      const oldOutbox = switchedStorage.outbox.filter((item) => item.accountId === accountId);
      const newSnapshots = switchedStorage.snapshots.filter((item) => item.accountId === secondAccountId);
      if (!oldSnapshots.length && !oldOutbox.length && switchedStorage.auth?.accountId === secondAccountId && newSnapshots.length > 0) break;
      await page.waitForTimeout(250);
    }
    const secondAccountSnapshots = switchedStorage.snapshots.filter((item) => item.accountId === secondAccountId);
    if (!secondAccountSnapshots.length) {
      console.log('Second account offline snapshot diagnostics:', JSON.stringify({
        authAccountId: switchedStorage.auth?.accountId || null,
        secondAccountId,
        secondAccountPaths: secondAccountSnapshots.map((item) => item.pathname),
        pageErrors,
      }));
    }
    assert.equal(switchedStorage.auth?.accountId, secondAccountId, 'Offline identity must now belong to the second Owner.');
    assert.equal(switchedStorage.snapshots.filter((item) => item.accountId === accountId).length, 0, 'Account switching must remove all prior staff snapshots.');
    assert.equal(switchedStorage.outbox.filter((item) => item.accountId === accountId).length, 0, 'Account switching must remove the prior staff outbox.');
    assert.ok(secondAccountSnapshots.length > 0, 'The second Owner must have an independent inventory snapshot.');

    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.waitForFunction(async (accountIdToRemove) => {
      const open = indexedDB.open('afsana-admin-offline-v1', 2);
      const db = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error || new Error('Could not open Admin PWA offline store.'));
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction(['meta', 'snapshots', 'outbox'], 'readonly');
          const auth = tx.objectStore('meta').get('last-auth');
          const snapshots = tx.objectStore('snapshots').getAll();
          const outbox = tx.objectStore('outbox').getAll();
          let authValue = null, snapshotValues = [], outboxValues = [];
          auth.onsuccess = () => { authValue = auth.result || null; };
          snapshots.onsuccess = () => { snapshotValues = snapshots.result || []; };
          outbox.onsuccess = () => { outboxValues = outbox.result || []; };
          tx.oncomplete = () => resolve(
            !authValue &&
            !snapshotValues.some((item) => item.accountId === accountIdToRemove) &&
            !outboxValues.some((item) => item.accountId === accountIdToRemove)
          );
          tx.onerror = () => reject(tx.error || new Error('Could not verify sign-out cleanup.'));
          tx.onabort = () => reject(tx.error || new Error('Sign-out cleanup verification was aborted.'));
        });
      } finally {
        db.close();
      }
    }, secondAccountId, { timeout: 20000 });
    const signedOutStorage = await readOfflineState(page);
    assert.equal(signedOutStorage.auth, null, 'Sign out must remove the saved offline identity.');
    assert.equal(signedOutStorage.snapshots.filter((item) => item.accountId === secondAccountId).length, 0, 'Sign out must remove the signed-in staff snapshots.');
    assert.equal(signedOutStorage.outbox.filter((item) => item.accountId === secondAccountId).length, 0, 'Sign out must remove the signed-in staff queue.');
    console.log('PASS: signing in as a second staff account deletes the previous account snapshots and outbox.');
    console.log('PASS: explicit sign-out removes the current account identity, snapshots and outbox.');

    console.log('PASS: offline threshold edit synced once with idempotency and version checks.');
    console.log('PASS: stale concurrent edit was marked Conflict and did not overwrite the newer server value.');
    console.log('PASS: same staff identity and inventory view restore after a full offline PWA reload.');
  } finally {
    try { await cleanup(); }
    finally { await mongoose.disconnect().catch(() => {}); }
  }
})().catch((error) => {
  console.error('Authenticated Admin PWA Preview test failed:', error?.stack || error?.message || error);
  process.exitCode = 1;
});
