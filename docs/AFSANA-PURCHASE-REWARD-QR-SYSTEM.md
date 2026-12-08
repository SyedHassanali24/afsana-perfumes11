# AFSANA Purchase Reward QR System

## Status
Implementation planning / feature branch: `feat/afsana-purchase-reward-qr`.
Do not deploy or merge until reviewed and explicitly approved.

## Permanent printed QR destination
`https://afsanaperfumes.store/privilege`

The printed QR is a static URL shared by every physical card. The phone camera / Google Lens opens the URL directly; the storefront does not need an in-page QR scanner.

## Reward policy
- Every eligible, successfully delivered purchase creates exactly one new reward cycle for that customer.
- The reward is tied to the unique order ID, not to the QR scan.
- Day 1–30 from reward activation: 30% discount.
- Day 31–45: 15% discount.
- After day 45: expired.
- One completed purchase can create only one reward cycle.
- A new eligible delivered purchase can create a new cycle even if the customer has used earlier rewards.
- Cancelled, returned, or refunded purchases must not earn a reward. Delivery is the earning event; refunded/returned cases must invalidate unused rewards associated with that order.

## Identity and abuse prevention
- QR visits are not reward activations.
- A customer must prove control of the contact details associated with eligible order history before seeing/claiming rewards.
- Each reward/coupon is customer-bound and order-bound.
- Coupons are one-use and validated server-side during checkout.
- The 30% and 15% windows are mutually exclusive for one reward cycle: redeeming either tier consumes that reward cycle and disables its alternative tier.
- Duplicate checkout requests and concurrent coupon submissions must not double-redeem.
- Rate-limit OTP requests and verification attempts; store only OTP digests; expire challenges and tokens.
- Never expose whether an arbitrary phone/email has an order in public responses.

## Existing project integration points reviewed
- Existing API router loads feature groups from `cloudflare/api-router.js`.
- Existing customer identity and account routes live under `cloudflare/api/account/index.js`.
- Existing orders are created in `services/orderService.js`; order status transition to `Delivered` is handled in `changeStatus`.
- Existing coupon validation and checkout redemption are server-side in `services/pricing.js` and `services/orderService.js`.
- Existing Mongo models are exported from `database/models/index.js`.
- Storefront routes are registered in `src/App.jsx`; admin navigation in `admin/components/Sidebar.jsx`.

## OTP delivery constraint
The repository has an email OTP delivery chain in `services/otpMailer.js` (EmailJS / Gmail / Resend / OpenMail paths). No SMS OTP provider was identified in the reviewed integration points. To avoid adding a paid provider, the initial implementation should verify the customer's phone + order email together and deliver the one-time code to the order email. Do not claim mobile SMS OTP unless a provider is configured.

## Admin requirements
Create a dedicated Purchase Rewards area with:
- summary counts: QR page visits, verified customers, active rewards, redeemed rewards, expired rewards;
- searchable reward/order/customer records;
- reward state and expiry;
- manual revoke/void action with audit log;
- configurable campaign enable/disable and offer copy, while preserving the approved 30% / 15% windows unless the owner changes them.

## Rollout safety
- Keep the printed destination stable.
- Do not print a working QR until `/privilege` and its APIs are deployed and smoke-tested on the production domain.
- Deploy only through the existing Cloudflare Worker + static assets architecture.
- No Netlify changes and no paid storage requirement.
