# AFSANA Admin PWA — isolated rollout

## Isolation contract

- The PWA is a separate Vite HTML entry at `/admin-app/`.
- It uses a dedicated `HashRouter`; its internal `/admin/*` routes live after the hash and do not take over the storefront or the existing `/admin/*` browser routes.
- It reuses the existing React admin page components, `AuthProvider`, `RequireAuth`, HTTP-only `afsana_staff` cookie session, and existing `/api/*` service layer.
- The public storefront entry (`index.html` + `src/main.jsx`), existing admin router (`src/App.jsx`), Cloudflare Worker, Worker routes, MongoDB configuration, and production secrets are not modified by this feature branch.
- The service worker is registered at `/admin-app/sw.js` with scope `/admin-app/`. It does not intercept `/api/*`, `/`, or `/admin/*`.
- The existing production manifest is untouched. The PWA has its own manifest and uses the already-published AFSANA app icons.

## Current phase in this branch

### Included

- Separate installable PWA entry point.
- Existing admin login, 2FA, forced password-change, route guards, role checks, and admin page components reused.
- Existing API origin and same-origin HTTP-only session cookies reused.
- Dedicated app install prompt and online/offline connection indicator.
- Offline caching of the PWA app shell and its Vite-built JavaScript/CSS/font dependencies.
- Account-scoped local snapshots of product list/categories, sanitized product details, sanitized Catalog setup lists (categories, collections, brands and fragrance families), inventory list and inventory summary. No authenticated API payloads are stored in CacheStorage.
- A static-only Service Worker policy. API and authenticated business responses are never stored in CacheStorage.

### Included: limited offline reads and one guarded offline edit

- After a successful online staff session, the PWA stores a minimal account identity and existing permission snapshot in IndexedDB for at most 12 hours.
- The app caches successful reads for the existing Admin product list, product categories, Catalog setup taxonomy lists (categories, collections, brands and fragrance families), inventory list and inventory summary endpoints. Query strings remain part of the snapshot key, so filtered pages do not overwrite each other.
- The existing product detail endpoint (`/products/admin/:id`) is also available as a local read-only view after it has been opened online. Its cached response is a strict projection of the fields needed by the existing product form mapper: product name/SKU/status/category/brand, short description, fragrance family/gender/concentration, notes, collection IDs, media URLs and variant selling price/size/SKU/barcode/basic stock counts.
- The product detail projection deliberately drops variant `costPrice`, creator IDs, SEO/tags/profile metadata, store IDs and other internal fields. When opened offline, the Product drawer shows an **Offline read-only** notice and disables all form fields, upload controls and saving. Product edits, price changes, variant changes and media uploads still require connectivity.
- Catalog setup taxonomy snapshots are a separate allowlisted projection containing only each entry's ID, name, slug, parent ID, product count, sort order and active status, plus safe pagination values. Descriptions, image URLs, SEO metadata and other fields from the raw taxonomy response are not persisted.
- Categories, Collections, Brands and Fragrance families can be viewed from their previously saved Catalog setup lists offline. The page clearly marks the view as **Offline read-only** and disables Add, Edit and Delete controls; no taxonomy write is queued or replayed.
- The snapshot key and queue are scoped to the staff account. A different account sign-in removes the prior account's cached snapshots and pending operations. Explicit logout and forced password change clear the local identity, snapshots and queue. A server 401/session expiry invalidates the local identity but preserves queued changes; the same staff member must authenticate online again before sync can resume. Auth transitions also invalidate older in-flight `/auth/me` refreshes so a response that returns after logout/account switch cannot restore the previous identity or re-create its offline snapshot.
- The authenticated Preview now signs in as a second disposable Owner after caching data for the first Owner, then verifies the first account's snapshots and outbox are removed before the second identity becomes active. It also uses the real Sign out control and verifies the current offline identity, snapshots and queue are deleted.
- Product, inventory and Catalog snapshots expire after 7 days. The offline connection notice reports the number of saved Admin views and the most recent successful snapshot time. Catalog search is disabled and pagination is hidden offline so users cannot switch to a filter or page that has not been saved on this device.
- **The only supported offline business edit is Inventory → Low-stock alert level.** It is saved locally with the staff account, inventory variant, original `updatedAt` version and a unique idempotency key. The queue stores no password, token, session cookie or re-authentication value.
- On reconnection, the PWA submits this one mutation to the existing inventory endpoint. The server verifies the existing `inventory.edit` permission, checks the exact version, commits the threshold change and audit log in the same MongoDB transaction, and uses the existing idempotency record to replay a result safely after network interruption.
- A newer server version is reported as **Conflict**; the queued edit does not overwrite that newer value. Other rejected requests are marked **Failed**. The PWA displays **Pending Sync**, **Syncing**, **Synced**, **Conflict** and **Failed** states.
- The PWA's sync-review panel lists recent queue items by product/size and SKU, alert level, state and any failure/conflict explanation. It links back to Inventory. Only terminal records (**Synced**, **Conflict**, **Failed**) can be dismissed from this device; Pending and Syncing entries cannot be deleted from the panel.
- Stock quantity adjustments, product details/prices, orders, customer data, CMS, finance, staff, messages and every other mutation remain online-only. Their offline requests are blocked and never queued.
- The storefront does not use the offline store or queue; its existing service-worker rule still excludes `/api/*`. Existing `/admin/` calls still use their pre-existing unversioned threshold path and are not enrolled in the PWA queue.

IndexedDB is local browser storage and is not application-level encrypted. Offline access is a convenience for the same trusted, unlocked device, not a replacement for server authentication or a secure device lock. Do not use this offline cache on shared/public devices.

### Explicitly not enabled yet

- Offline re-authentication or offline access to orders, customers, customer contacts, finance, staff, messages, security, backups, marketing campaigns or other personal/sensitive business records.
- Offline edits to products, catalog taxonomy (categories, collections, brands or fragrance families), stock quantities, prices, orders, CMS, finance or any other business data apart from the low-stock alert level.
- Offline edits that bypass the current role permission check, version check, audit log or idempotency protection.
- Any claim that a queued operation is saved to the production database before the server confirms it.

Passwords, OTPs, reauthentication inputs, session cookies, tokens and secret values must never be written to IndexedDB or an offline queue.
## Build and test

The general and Admin PWA CI workflows run syntax checks, the unit suite, and production Vite builds. The Admin PWA CI verifies the dedicated PWA HTML, manifest and Service Worker outputs.

The isolated Preview workflow deploys a unique Worker URL with `afsana_preview_employee_ops` only. It verifies that protected admin APIs require a session, signs in a disposable staging Owner, verifies sanitized Catalog setup lists remain read-only offline, exercises an offline threshold edit through reconnect, verifies an intentional stale-version conflict does not overwrite the server value, and checks a full offline reload. A separate browser run checks desktop and mobile app shell, manifest, Service Worker scope and offline navigation. The preview workflow fails closed if the staging database is unavailable or misidentified.

## Release rule

The current limited offline phase has passed authenticated staging Preview checks. This branch is still a Draft and must not be treated as a fully offline-capable application. Do not merge or deploy without a separate review and explicit rollout decision. The storefront and existing admin remain unchanged unless a separate, reviewed change explicitly authorizes otherwise.
