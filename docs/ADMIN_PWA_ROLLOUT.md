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

### Explicitly not enabled yet

- Offline re-authentication or offline access to cached business records.
- IndexedDB persistence of orders, products, customer information, finance or staff data.
- Offline write queue or automatic mutation replay.
- Claims that any offline change was saved or synchronized.

These capabilities must not be enabled until identity-bound local data retention, logout/account-switch cleanup, endpoint-level idempotency, optimistic concurrency/version checks, and conflict resolution have been implemented and tested. Passwords, OTPs, reauthentication inputs, session cookies, tokens, and secret values must never be written to IndexedDB or an offline queue.

## Build and test

The isolated CI workflow runs syntax checks, the existing unit suite, and a production Vite build. It verifies that the dedicated PWA HTML, manifest and Service Worker are emitted. It does not have Cloudflare credentials and cannot deploy production.

## Release rule

Do not merge or deploy this branch as a fully offline-capable application. First test the separate PWA URL in an isolated preview, then implement and test the IndexedDB read snapshot and safe mutation-sync phases. The storefront and existing admin remain unchanged unless a separate, reviewed change explicitly authorizes otherwise.
