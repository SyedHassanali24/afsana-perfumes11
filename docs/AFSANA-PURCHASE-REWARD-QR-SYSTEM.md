# AFSANA Purchase Reward QR System

## Status
Feature branch implementation in progress: `feat/afsana-purchase-reward-qr`. Production remains unchanged; do not merge or deploy until reviewed and explicitly approved.
Do not deploy or merge until reviewed and explicitly approved.

## Permanent printed QR destination
`https://afsanaperfumes.store/privilege`

The printed QR is a static URL shared by every physical card. The phone camera / Google Lens opens the URL directly; the storefront does not need an in-page QR scanner.

## Reward policy
- Every eligible, successfully delivered and paid purchase with a customer record and valid checkout email creates exactly one new reward cycle for that customer. COD is marked paid on delivery; a delivered bank-transfer order earns its reward once payment is confirmed. Guest checkout is supported because checkout creates or matches a customer record by phone; the order must still contain a valid checkout email for OTP activation.
- The reward is tied to the unique order ID, not to the QR scan.
- Day 1–30 from reward activation: 30% discount.
- Day 31–45: 15% discount.
- After day 45: expired.
- One completed purchase can create only one reward cycle.
- A new eligible delivered purchase can create a new cycle even if the customer has used earlier rewards.
- Cancelled, returned, or refunded purchases must not earn a reward. Delivery is the earning event; refunded/returned cases must invalidate unused rewards associated with that order.

## Identity and abuse prevention
- QR visits are not reward activations.
- Activation requires the exact order number and the valid email saved with that order; a six-digit OTP is sent to that email. Sending a replacement code invalidates all earlier outstanding codes for that reward.
- OTP validity is 10 minutes, with a 60-second per-reward resend cooldown and a five-attempt verification cap.
- Each reward/coupon is customer-bound and order-bound.
- Coupons are one-use and validated server-side during checkout.
- The 30% and 15% windows are mutually exclusive for one reward cycle: redeeming either tier consumes that reward cycle and disables its alternative tier.
- Duplicate checkout requests and concurrent coupon submissions must not double-redeem.
- Rate-limit OTP requests and verification attempts; store HMAC-protected OTP digests; expire challenges automatically.
- Never expose whether an arbitrary phone/email has an order in public responses.

## Existing project integration points reviewed
- Existing API router loads feature groups from `cloudflare/api-router.js`.
- Existing customer identity and account routes live under `cloudflare/api/account/index.js`.
- Existing orders are created in `services/orderService.js`; order status transition to `Delivered` is handled in `changeStatus`.
- Existing coupon validation and checkout redemption are server-side in `services/pricing.js` and `services/orderService.js`.
- Existing Mongo models are exported from `database/models/index.js`.
- Storefront routes are registered in `src/App.jsx`; admin navigation in `admin/components/Sidebar.jsx`.

## Current implementation
- Eligible paid + delivered orders with a customer record and valid checkout email automatically receive one `Unclaimed` reward record, protected by a unique order index.
- `/privilege` is a storefront page and the API routes are `/api/privilege/activate/request` and `/api/privilege/activate/verify`.
- Successful email OTP verification activates the cycle and creates customer-bound 30% and 15% coupons.
- Checkout verifies the reward tier against the activation timestamp and original order eligibility; redeeming either tier marks the reward `Redeemed` and disables the alternative coupon in the same transaction.
- Admin APIs and the `Privilege Card Manager` page support search, QR page visits, unique visitors, verified activations, status counts, manual issue for eligible paid + delivered orders with a valid checkout email, and audited revoke.
- Re-verifying an already active reward lets the customer recover the same codes without restarting its countdown.
- Reward records are marked `Expired` and their coupons disabled when the manager summary/list is loaded after expiry. A background expiry job is not yet included.

## OTP delivery constraint
The repository has an email OTP delivery chain in `services/otpMailer.js` (EmailJS / Gmail / Resend / OpenMail paths). The reward activation flow reuses the configured transactional email provider. No SMS OTP provider is added or required.

## Admin requirements
Remaining follow-up work:
- Add a scheduled expiry task rather than relying only on manager reads to mark expired records.
- Add campaign enable/disable and editable offer copy only if the owner requests it; preserve the approved 30% / 15% windows by default.

## Rollout safety
- Keep the printed destination stable.
- Do not print a working QR until `/privilege` and its APIs are deployed and smoke-tested on the production domain.
- Deploy only through the existing Cloudflare Worker + static assets architecture.
- No Netlify changes and no paid storage requirement.
