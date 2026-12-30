import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import useApi from '../../hooks/useApi';
import { accountApi, ordersApi } from '../../services';
import Button from '../../../admin/components/Button';
import { Field, Input, Select } from '../../../admin/components/FormFields';
import { Container, PageTitle, StateBox } from '../ui';
import { useCart } from '../CartContext';
import { useCustomer } from '../../customer/CustomerAuthContext';
import useQuote from '../useQuote';
import { Totals } from './CartPage';
import { money, PAYMENT_LABEL, BANK_NOTE } from '../format';
import useTitle from '../useTitle';
import useShopSettings from '../useShopSettings';
import { getReferralCode } from '../trafficTracking';
import { sendAnalyticsEvent } from '../trafficTracking';
import TurnstileWidget from '../../components/TurnstileWidget';

const blank = { name: '', phone: '', email: '', line1: '', line2: '', city: '', postalCode: '' };

function newCheckoutKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const CHECKOUT_KEY_PREFIX = 'afsana_checkout_pending_v1:';
const CHECKOUT_KEY_TTL = 24 * 60 * 60 * 1000;

async function checkoutPayloadSignature(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function pendingCheckoutKey(signature) {
  const storageKey = CHECKOUT_KEY_PREFIX + signature;
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.expiresAt > Date.now() && /^[A-Za-z0-9._:-]{8,128}$/.test(saved.key || '')) return saved.key;
  } catch {}
  const key = newCheckoutKey();
  try {
    sessionStorage.setItem(storageKey, JSON.stringify({ key, expiresAt: Date.now() + CHECKOUT_KEY_TTL }));
  } catch {}
  return key;
}

function clearPendingCheckoutKey(signature, key) {
  try {
    const storageKey = CHECKOUT_KEY_PREFIX + signature;
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
    if (saved?.key === key) sessionStorage.removeItem(storageKey);
  } catch {}
}

export default function CheckoutPage() {
  useTitle('Checkout');
  const shop = useShopSettings();
  const navigate = useNavigate();
  const { items, couponCode, clear } = useCart();
  const { status, customer } = useCustomer();
  const saved = useApi(() => (status === 'authed' ? accountApi.addresses() : Promise.resolve({ addresses: [] })), [status]);
  const [f, setF] = useState(blank);
  const { data: q, loading, error, reload } = useQuote(items, couponCode, f.city);
  const quoteUpdating = loading || !!(q && String(q.delivery?.city || '').trim().toLowerCase() !== f.city.trim().toLowerCase());
  const [pay, setPay] = useState('COD');
  const [whatsappMarketingOptIn, setWhatsappMarketingOptIn] = useState(false);
  const [whatsappOrderUpdatesOptIn, setWhatsappOrderUpdatesOptIn] = useState(false);
  const [emailMarketingOptIn, setEmailMarketingOptIn] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const addressPrefilled = useRef(false);
  const checkoutAttempt = useRef({ signature: '', key: '' });
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));
  const fill = (a) => setF((s) => ({ ...s, name: a.fullName || s.name, phone: a.phone || s.phone, line1: a.line1 || '', line2: a.line2 || '', city: a.city || '', postalCode: a.postalCode || '' }));

  const checkoutAnalyticsSent = useRef(false);
  useEffect(() => {
    if (items.length && !checkoutAnalyticsSent.current) {
      checkoutAnalyticsSent.current = true;
      sendAnalyticsEvent('begin_checkout', { quantity: items.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0), couponCode: couponCode || '' });
    }
  }, [items, couponCode]);

  useEffect(() => {
    if (status !== 'authed' || !customer) return;
    setF((s) => ({ ...s, name: s.name || customer.name || '', phone: s.phone || customer.phone || '', email: s.email || customer.email || '' }));
  }, [status, customer]);
  useEffect(() => {
    if (addressPrefilled.current || !saved.data) return;
    const d = (saved.data.addresses || []).find((a) => a.isDefault);
    if (d) fill(d);
    addressPrefilled.current = true;
  }, [saved.data]);

  const submit = async (e) => {
    e.preventDefault();
    if (busy || quoteUpdating || !q?.canCheckout) return;
    setErrors({}); setFormError('');
    const checkoutPayload = {
      items, couponCode: couponCode || undefined, referralCode: getReferralCode() || undefined,
      whatsappMarketingOptIn, whatsappOrderUpdatesOptIn, emailMarketingOptIn, paymentMethod: pay, turnstileToken,
      customer: { name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim() || undefined },
      shippingAddress: { fullName: f.name.trim(), phone: f.phone.trim(), line1: f.line1.trim(), line2: f.line2.trim() || undefined, city: f.city.trim(), postalCode: f.postalCode.trim() || undefined },
    };
    // A Turnstile token is single-use and rotates after a failed attempt. It must not
    // create a new checkout idempotency key for the same order payload. Keep only a
    // SHA-256 fingerprint in sessionStorage so a page refresh can safely retry.
    setBusy(true);
    let signature = '';
    let idempotencyKey = '';
    try {
      signature = await checkoutPayloadSignature({ ...checkoutPayload, turnstileToken: undefined });
      idempotencyKey = checkoutAttempt.current.signature === signature
        ? checkoutAttempt.current.key
        : pendingCheckoutKey(signature);
      checkoutAttempt.current = { signature, key: idempotencyKey };
      const { order } = await ordersApi.checkout(checkoutPayload, idempotencyKey);
      clearPendingCheckoutKey(signature, idempotencyKey);
      checkoutAttempt.current = { signature: '', key: '' };
      sendAnalyticsEvent('purchase', {
        orderValue: Number(order?.total || q.total || 0),
        couponCode: couponCode || '',
        checkoutCity: f.city,
        products: (q.lines || []).filter((line) => line.status !== 'unavailable').slice(0, 12).map((line) => ({ name: line.name, quantity: Number(line.quantity) || 1, lineTotal: Number(line.lineTotal) || 0 })),
      });
      clear();
      navigate(`/order-success/${order.orderNumber}`, { replace: true, state: { order } });
    } catch (err) {
      sendAnalyticsEvent('checkout_error', { errorType: String(err?.code || err?.status || 'checkout_error'), errorMessage: String(err?.message || 'Checkout could not be completed').slice(0, 180) });
      const fe = {}; (err.details || []).forEach((d) => { fe[d.path] = d.message; });
      setErrors(fe);
      if (err.code === 'OUT_OF_STOCK' || err.code === 'ITEM_UNAVAILABLE') { setFormError(`${err.message} Please review your cart.`); reload(); }
      else setFormError(err.code === 'VALIDATION_ERROR' ? 'Please fix the highlighted fields.' : err.status === 429 ? 'Too many attempts. Please wait a few minutes.' : err.message);
    } finally { setBusy(false); setTurnstileToken(''); setTurnstileResetKey(v => v + 1); }
  };

  if (items.length === 0) return <Container><div className="py-16 text-center space-y-4"><p className="afsana-checkout-muted">Your cart is empty.</p><Link to="/shop"><Button>Browse perfumes</Button></Link></div></Container>;

  return (
    <div className="afsana-checkout afsana-checkout-reference">
    <Container>
      <PageTitle title="Checkout" subtitle="Securely complete your fragrance order." />
      <StateBox loading={loading && !q} error={error} onRetry={reload}>
        {q && !q.canCheckout && <div className="rounded-xl border border-[#748e40]/20 bg-[#b4bf41]/10 p-4 text-sm mb-6" role="alert">Some items in your cart need attention. <Link to="/cart" className="underline">Review your cart</Link></div>}
        {q && (
          <form onSubmit={submit} className="afsana-checkout-grid grid gap-6 sm:gap-8 lg:grid-cols-[1fr_360px]" noValidate>
            <div className="afsana-checkout-main space-y-6">
              {status !== 'authed' && <p className="afsana-checkout-signin rounded-xl px-4 py-3 text-sm">Have an account? <Link to="/login" state={{ from: '/checkout' }} className="underline text-[#263e0e]">Sign in</Link> to use your saved addresses and see this order in your account.</p>}
              <section className="afsana-checkout-section space-y-4 rounded-2xl border p-5 sm:p-6">
                <h2 className="afsana-checkout-heading">Contact</h2>
                <Field label="Full name" error={errors['customer.name']}><Input required autoComplete="name" value={f.name} onChange={set('name')} error={errors['customer.name']} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Phone" error={errors['customer.phone']} hint="We call or message this number about your order."><Input required inputMode="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} placeholder="0300 1234567" error={errors['customer.phone']} /></Field>
                  <Field label="Email" error={errors['customer.email']}><Input required type="email" autoComplete="email" value={f.email} onChange={set('email')} placeholder="you@example.com" error={errors['customer.email']} /></Field>
                </div>
                <label className="flex items-start gap-3 rounded-xl border border-[#263e0e]/10 bg-white/70 p-3 text-sm text-[#5f654f]">
                  <input type="checkbox" checked={whatsappOrderUpdatesOptIn} onChange={(e) => setWhatsappOrderUpdatesOptIn(e.target.checked)} className="mt-1 accent-[#263e0e]" />
                  <span><strong className="font-medium text-[#263e0e]">Send my order confirmation on WhatsApp.</strong><span className="block mt-1 text-xs">Optional. If selected, AFSANA will send one order-confirmation message to the phone number above after your order is placed. This is not promotional messaging; WhatsApp message charges may apply. Marketing offers are a separate choice.</span></span>
                </label>
                <label className="flex items-start gap-3 rounded-xl border border-[#263e0e]/10 bg-white/70 p-3 text-sm text-[#5f654f]">
                  <input type="checkbox" checked={whatsappMarketingOptIn} onChange={(e) => setWhatsappMarketingOptIn(e.target.checked)} className="mt-1 accent-[#263e0e]" />
                  <span><strong className="font-medium text-[#263e0e]">Receive AFSANA offers on WhatsApp.</strong><span className="block mt-1 text-xs">Optional. You agree to receive occasional AFSANA offers shared manually by our team. Contact AFSANA support to withdraw consent.</span></span>
                </label>
                <label className="flex items-start gap-3 rounded-xl border border-[#263e0e]/10 bg-white/70 p-3 text-sm text-[#5f654f]">
                  <input type="checkbox" checked={emailMarketingOptIn} onChange={(e) => setEmailMarketingOptIn(e.target.checked)} className="mt-1 accent-[#263e0e]" />
                  <span><strong className="font-medium text-[#263e0e]">Email me AFSANA offers and new fragrance updates.</strong><span className="block mt-1 text-xs">Optional. Your order emails will still arrive either way. You can unsubscribe from promotional emails at any time.</span></span>
                </label>
              </section>
              <section className="space-y-4 rounded-2xl border border-[#263e0e]/10 bg-[#faf8f4] p-5 sm:p-6 shadow-[0_18px_50px_rgba(24,35,8,.06)]">
                <h2 className="font-display text-xl">Delivery address</h2>
                {(saved.data?.addresses || []).length > 0 && <Field label="Use a saved address"><Select defaultValue={(saved.data.addresses.find((a) => a.isDefault) || {}).id} onChange={(e) => { const a = saved.data.addresses.find((x) => x.id === e.target.value); if (a) fill(a); }}>{saved.data.addresses.map((a) => <option key={a.id} value={a.id}>{a.type} — {a.line1}, {a.city}</option>)}</Select></Field>}
                <Field label="Address" error={errors['shippingAddress.line1']}><Input required autoComplete="address-line1" value={f.line1} onChange={set('line1')} placeholder="House, street, area" error={errors['shippingAddress.line1']} /></Field>
                <Field label="Apartment, landmark (optional)"><Input autoComplete="address-line2" value={f.line2} onChange={set('line2')} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="City" error={errors['shippingAddress.city']}><Input required autoComplete="address-level2" value={f.city} onChange={set('city')} error={errors['shippingAddress.city']} /></Field>
                  <Field label="Postal code (optional)"><Input autoComplete="postal-code" value={f.postalCode} onChange={set('postalCode')} /></Field>
                </div>
              </section>
              <section className="afsana-checkout-section afsana-checkout-payment space-y-3 rounded-2xl border p-5 sm:p-6">
                <h2 className="font-display text-xl">Payment</h2>
                {Object.entries(PAYMENT_LABEL).map(([k, label]) => (
                  <label key={k} className={`flex items-start gap-3 rounded-xl border p-4 cursor-pointer transition ${pay === k ? 'border-[#263e0e] bg-[#263e0e]/5' : 'border-[#263e0e]/10 hover:border-[#263e0e]/20'}`}>
                    <input type="radio" name="pay" value={k} checked={pay === k} onChange={() => setPay(k)} className="mt-1 accent-[#263e0e]" />
                    <span><span className="block text-sm font-medium">{label}</span><span className="afsana-checkout-payment-copy block mt-1">{k === 'COD' ? 'Pay in cash when your order arrives.' : (shop?.bank ? 'We will show our bank account right after you place the order.' : BANK_NOTE)}</span></span>
                  </label>
                ))}
              </section>
            </div>
            <aside className="afsana-checkout-summary rounded-2xl border p-5 sm:p-6 h-fit space-y-5 lg:sticky lg:top-24">
              <h2 className="font-display text-xl">Order summary</h2>
              <ul className="space-y-2 text-sm">{q.lines.map((l) => <li key={l.variantId} className="flex justify-between gap-3"><span className="afsana-checkout-muted">{l.name} {l.label} × {l.quantity}</span><span className="tabular-nums">{l.status === 'unavailable' ? '—' : money(l.lineTotal)}</span></li>)}</ul>
              <Totals q={q} />
              {formError && <p role="alert" className="afsana-checkout-error text-sm">{formError}</p>}
              <TurnstileWidget action="checkout" onToken={setTurnstileToken} resetKey={turnstileResetKey} />
              <Button type="submit" className="afsana-checkout-submit w-full min-h-12 rounded-xl" disabled={busy || quoteUpdating || !q.canCheckout || !turnstileToken}>{quoteUpdating ? 'Updating delivery…' : busy ? 'Placing order…' : `Place order · ${money(q.total)}`}</Button>
              <p className="afsana-checkout-note text-xs leading-5">By placing your order, you agree to our <Link to="/terms-of-service" className="font-medium text-[#263e0e] underline underline-offset-2">Terms of Service</Link>, including the 15-day return and refund terms.</p>
              <p className="afsana-checkout-note text-xs">Final price and stock are confirmed by our server when you place the order.</p>
            </aside>
          </form>
        )}
      </StateBox>
    </Container>
    </div>
  );
}