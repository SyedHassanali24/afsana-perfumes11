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
- A static-only Service Worker policy. API and authenticated business responses are never stored in CacheStorage.

### Included: limited read-only offline snapshots

- After a successful online staff session, the PWA stores a minimal account identity and existing permission snapshot in IndexedDB for at most 12 hours.
- The app caches only successful reads for the existing admin product list, product categories, inventory list and inventory summary endpoints. Query strings remain part of the snapshot key, so filtered pages do not overwrite each other.
- The snapshot key is scoped to the staff account. A different account sign-in removes the prior account's cached business snapshots; logout, a server 401/403, or forced password change clears the local offline identity and its snapshots.
- Product/stock snapshots expire after 7 days, and the UI shows the number of still-valid saved views and last sync time.
- When the browser reports offline, API mutations are blocked locally with an explicit read-only error. No mutation is stored or replayed later.
- The storefront does not enter this code path; the existing service-worker rule still excludes /api/*.

IndexedDB is local browser storage and is not application-level encrypted. Offline access is a convenience for the same trusted, unlocked device, not a replacement for server authentication or a secure device lock. Do not use this offline cache on shared/public devices.

### Explicitly not enabled yet

- Offline re-authentication or offline access to orders, customers, customer contacts, finance, staff, messages, security, backups, marketing campaigns or other personal/sensitive business records.
- Offline edits to products, stock, orders, CMS, finance or any other business data.
- Offline write queue, automatic mutation replay, pending-sync states or conflict resolution.
- Any claim that a change made offline was saved or synchronized.

A future offline-write phase must first add endpoint-level idempotency, optimistic concurrency/version checks, per-operation permission validation, clear conflict handling and audit logging. Passwords, OTPs, reauthentication inputs, session cookies, tokens and secret values must never be written to IndexedDB or an offline queue.

## Build and test

The isolated CI workflow runs syntax checks, the existing unit suite, and a production Vite build. It verifies that the dedicated PWA HTML, manifest and Service Worker are emitted. It does not have Cloudflare credentials and cannot deploy production.

## Release rule

Do not merge or deploy this branch as a fully offline-capable application. First test the separate PWA URL in an isolated preview, then test the limited read-only snapshots and separately design the guarded mutation-sync phase. The storefront and existing admin remain unchanged unless a separate, reviewed change explicitly authorizes otherwise.
