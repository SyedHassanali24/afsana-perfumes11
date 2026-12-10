# Afsana Perfumes — Cloudflare deployment

Afsana is hosted by the Cloudflare Worker and its Static Assets binding. MongoDB Atlas remains the database.

## Local development
1. Install dependencies: `npm install`.
2. Put local secrets in Wrangler's `.dev.vars` file (never commit secrets).
3. Run `npm run api` to start the Worker on port 8787.
4. In a second terminal run `npm run dev`; Vite proxies `/api/*` to the Worker.
5. Verify with `npm run check`, `npm test`, and `npm run build`.

## Production safety
- Preserve the existing Cloudflare Worker bindings, Durable Object, media KV namespace, domain, and variables.
- Production deployment remains manually gated in `.github/workflows/cloudflare-worker.yml`. Do not trigger it unless the exact reviewed change has been approved with `DEPLOY-HASSAN-APPROVED`.
- Configure Worker secrets in Cloudflare: `MONGODB_URI`, `MONGODB_DB_NAME`, `JWT_SECRET`, and only the integration secrets that are enabled.
- Confirm product images upload and read back, authentication, CMS, products, and dashboard APIs before production release.
- The Hassan storefront/dashboard visual baseline must remain unchanged.

## Health checks
- `/api/health` checks application/database configuration.
- `/api/health/mongodb` checks the Cloudflare MongoDB connection.


## Employee Operations idempotent financial writes

- Agent sales, franchise supply creation/payments, stock transfer creation, commission payouts and payroll disbursements require an `Idempotency-Key` request header; missing or malformed keys are rejected before any business write.
- The same key is scoped by store, authenticated actor, operation and request content. Repeated requests replay the stored result; reusing a key for different content returns a conflict.
- Idempotency claims and their business writes commit in one MongoDB transaction. Records expire after 30 days using a TTL index.
- Before enabling this code in any environment, run the database unique-index preflight against that environment, then apply the reviewed schema indexes so `IdempotencyRecord` has its unique compound key and TTL index. Do not run index sync against production until the production backup and preflight have been reviewed.

## Cloudflare Worker Previews (staging)

- Pull-request Previews are separate from the production Worker. Each Preview gets its own Durable Object namespace/storage; the Preview KV binding points to the dedicated `afsana-media-free-preview` namespace.
- Preview MongoDB access is fail-closed. Set the secret `MONGODB_PREVIEW_URI` on the Preview (not the production `MONGODB_URI`) and use the non-secret Preview database name `MONGODB_PREVIEW_DB_NAME=afsana_preview_employee_ops`.
- The preview connector rejects the production database name, refuses to use `MONGODB_URI` as a fallback, and rejects a Preview URI that is identical to the configured production URI.
- To configure the Preview database secret for the employee-operations branch, use Wrangler's Preview secret command from the repository root:
  `npx wrangler preview secret put MONGODB_PREVIEW_URI --name feat/employee-business-operations --config cloudflare/wrangler.toml`
- Do not copy production database credentials into a Preview. Until a separate staging URI is configured, the Preview's static frontend can load, but database-backed API/login tests will fail closed and are not considered complete.
- For local staging-only database checks, use a private, uncommitted environment file or shell session with `MONGODB_URI` set to the dedicated staging cluster URI and `MONGODB_DB_NAME=afsana_preview_employee_ops`. Never point these scripts at the production URI.
- Run `npm run db:indexes:preflight` first and review every reported conflict. Stop and resolve conflicts before proceeding.
- Only after a clean preflight, run `npm run db:indexes` against that same staging database. This uses createIndexes and does not drop existing indexes.
- Run `npm run db:upgrade-employee-roles` first as a dry run. Review the proposed module grants; apply with `npm run db:upgrade-employee-roles -- --apply` only after the dry-run output is approved.
- Finally, complete browser acceptance with Owner, Admin, Manager, username-only Staff, Receiving Agent and Franchise Agent accounts. No staging migration or browser acceptance is implied by a successful CI build.
