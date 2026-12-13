import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { X, ShoppingBag, ArrowRight, Trash2, Plus, Minus, Tag, Check, Sparkles, Truck, ShieldCheck, AlertCircle } from 'lucide-react';
import { useCustomer } from '../customer/CustomerAuthContext';
import { useCart } from './CartContext';
import useQuote from './useQuote';
import { money } from './format';

export default function CartDrawer() {
  const { drawerOpen, closeDrawer, items, count, setQty, remove, couponCode, setCoupon } = useCart();
  const { data: quoteData, loading: quoteLoading } = useQuote(items, couponCode, undefined, drawerOpen);
  const { status: customerStatus } = useCustomer();
  const quote = quoteData || { lines: [], subtotal: 0, discount: 0, shipping: 0, total: 0 };
  const navigate = useNavigate();
  const [couponInput, setCouponInput] = useState('');

  useEffect(() => {
    setCouponInput(couponCode || '');
  }, [couponCode]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') closeDrawer();
    };
    if (drawerOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', onKey);
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [drawerOpen, closeDrawer]);

  if (!drawerOpen) return null;

  const freeThreshold = 7500;
  const subtotal = Number(quote.subtotal) || 0;
  const progressPct = Math.min(100, Math.round((subtotal / freeThreshold) * 100));
  const remainingForFree = Math.max(0, freeThreshold - subtotal);
  const shippingUnlocked = remainingForFree === 0;

  const applyCoupon = (event) => {
    event.preventDefault();
    setCoupon(couponInput.trim().toUpperCase());
  };

  const continueToCheckout = () => {
    closeDrawer();
    navigate('/checkout');
  };

  return (
    <div className="afsana-cart-overlay fixed inset-0 z-[70] flex justify-end" aria-label="Your bag">
      <button type="button" className="afsana-cart-backdrop fixed inset-0" onClick={closeDrawer} aria-label="Close bag" />
      <aside className="afsana-cart-drawer relative z-10 flex h-full w-full flex-col" role="dialog" aria-modal="true" aria-label="Your shopping bag">
        <header className="afsana-cart-header">
          <div className="flex min-w-0 items-center gap-4">
            <span className="afsana-cart-header-icon"><ShoppingBag aria-hidden="true" /></span>
            <div className="min-w-0">
              <p className="afsana-cart-brandline">AFSANA <span>·</span> THE ART OF SCENT</p>
              <div className="afsana-cart-heading-row">
                <h2>Your bag</h2>
                <span className="afsana-cart-count-pill">{count}</span>
              </div>
              <p>{count} {count === 1 ? 'fragrance' : 'fragrances'} selected</p>
            </div>
          </div>
          <button type="button" className="afsana-cart-close" onClick={closeDrawer} aria-label="Close shopping bag">
            <X aria-hidden="true" />
          </button>
        </header>

        {items.length > 0 && (
          <section className={'afsana-cart-shipping ' + (shippingUnlocked ? 'is-unlocked' : '')} aria-label="Free shipping progress">
            <div className="afsana-cart-shipping-heading">
              <div className="afsana-cart-shipping-copy">
                {shippingUnlocked ? (
                  <>
                    <p className="afsana-cart-shipping-unlocked"><Sparkles aria-hidden="true" /> Complimentary express shipping unlocked</p>
                    <span className="afsana-cart-shipping-subline">Your order qualifies for complimentary delivery.</span>
                  </>
                ) : (
                  <>
                    <p>Add <strong>{money(remainingForFree)}</strong> more for <b>complimentary express shipping</b></p>
                    <span className="afsana-cart-shipping-subline">A little more fragrance, with delivery on us.</span>
                  </>
                )}
              </div>
              <span className="afsana-cart-shipping-percent">{progressPct}%</span>
            </div>
            <div
              className="afsana-cart-progress-track"
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin="0"
              aria-valuemax="100"
              aria-label="Free shipping progress"
            >
              <span style={{ width: progressPct + '%' }} />
            </div>
            <div className="afsana-cart-shipping-foot">
              <Truck aria-hidden="true" />
              <span>Free express shipping on orders above PKR 7,500</span>
            </div>
          </section>
        )}

        <div className="afsana-cart-items">
          {items.length === 0 ? (
            <div className="afsana-cart-empty">
              <span className="afsana-cart-empty-icon"><ShoppingBag aria-hidden="true" /></span>
              <h3>Your bag is waiting</h3>
              <p>Your next favourite fragrance is waiting to be discovered.</p>
              <button type="button" onClick={() => { closeDrawer(); navigate('/shop'); }}>
                Explore fragrances <ArrowRight aria-hidden="true" />
              </button>
            </div>
          ) : quoteLoading && !quoteData ? (
            <div className="afsana-cart-loading" role="status">
              <span className="afsana-cart-loading-mark"><ShoppingBag aria-hidden="true" /></span>
              <strong>Preparing your selection</strong>
              <p>Checking fragrance availability and today’s prices…</p>
            </div>
          ) : (quote.lines || []).map((line) => {
            const item = items.find((entry) => entry.variantId === line.variantId);
            const qty = item?.quantity || 1;
            const productPath = line.slug ? '/product/' + line.slug : '/shop';
            return (
              <article key={line.variantId} className="afsana-cart-item">
                <Link to={productPath} onClick={closeDrawer} className="afsana-cart-product-image" aria-label={'View ' + line.name}>
                  {line.image?.url ? <img src={line.image.url} alt={line.name} /> : <span>AFSANA</span>}
                </Link>
                <div className="afsana-cart-product-details">
                  <div className="afsana-cart-product-top">
                    <div className="min-w-0">
                      <Link to={productPath} onClick={closeDrawer} className="afsana-cart-product-name">{line.name}</Link>
                      <p className="afsana-cart-product-meta">
                        {line.label || '50ml'} <span>·</span> {line.concentration || 'Extrait de Parfum'}
                      </p>
                      {line.status && line.status !== 'ok' && (
                        <p className="afsana-cart-item-warning" role="status">
                          {line.status === 'out_of_stock' ? 'Currently sold out' :
                            line.status === 'limited' ? 'Only ' + line.available + ' left' :
                              line.status === 'unavailable' ? 'No longer available' : 'Availability needs review'}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => remove(line.variantId)}
                      className="afsana-cart-remove"
                      aria-label={'Remove ' + line.name}
                      title="Remove item"
                    >
                      <Trash2 aria-hidden="true" /><span>Remove</span>
                    </button>
                  </div>
                  <div className="afsana-cart-product-bottom">
                    <div className="afsana-cart-quantity" aria-label={'Quantity for ' + line.name}>
                      <button
                        type="button"
                        onClick={() => setQty(line.variantId, Math.max(1, qty - 1))}
                        disabled={qty <= 1}
                        aria-label={'Decrease ' + line.name + ' quantity'}
                      >
                        <Minus aria-hidden="true" />
                      </button>
                      <span aria-live="polite">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty(line.variantId, qty + 1)}
                        aria-label={'Increase ' + line.name + ' quantity'}
                      >
                        <Plus aria-hidden="true" />
                      </button>
                    </div>
                    <div className="afsana-cart-price">
                      <strong>{money(line.lineTotal)}</strong>
                      {qty > 1 && <span>{money(line.unitPrice)} each</span>}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {items.length > 0 && quoteData && (
          <footer className="afsana-cart-footer">
            <section className="afsana-cart-coupon-panel" aria-label="Discount code">
              <div className="afsana-cart-coupon-heading">
                <div>
                  <span className="afsana-cart-footer-eyebrow">A LITTLE SOMETHING EXTRA</span>
                  <label htmlFor="afsana-cart-coupon">Discount code</label>
                </div>
                <span className="afsana-cart-coupon-prompt"><Tag aria-hidden="true" /> Have a code?</span>
              </div>
              <form onSubmit={applyCoupon} className="afsana-cart-coupon">
                <div className="afsana-cart-coupon-row">
                  <span><Tag aria-hidden="true" /></span>
                  <input
                    id="afsana-cart-coupon"
                    type="text"
                    value={couponInput}
                    onChange={(event) => setCouponInput(event.target.value.toUpperCase())}
                    placeholder="Enter your discount code"
                    autoComplete="off"
                    aria-label="Discount code"
                  />
                  <button type="submit" disabled={!couponInput.trim()}>Apply</button>
                </div>
              </form>
              {quote.coupon?.valid && (
                <div className="afsana-cart-coupon-success" role="status">
                  <span><Check aria-hidden="true" /> Code {quote.coupon.code} applied</span>
                  <strong>−{money(quote.discount)}</strong>
                </div>
              )}
              {quote.coupon?.valid === false && couponCode && (
                <div className="afsana-cart-coupon-error" role="alert">
                  <span className="afsana-cart-coupon-error-icon"><AlertCircle aria-hidden="true" /></span>
                  <div className="afsana-cart-coupon-error-copy">
                    <strong>Code couldn’t be applied</strong>
                    <p>{quote.coupon.message || 'This discount code is not valid for this order.'}</p>
                    {customerStatus === 'guest' && (
                      <Link to="/login" state={{ from: '/cart' }} onClick={closeDrawer}>
                        Sign in with your original purchase account <ArrowRight aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              )}
              <p className="afsana-cart-coupon-note">Some AFSANA privilege rewards are linked to the account used for the original purchase.</p>
            </section>

            <div className="afsana-cart-totals">
              <div><span>Subtotal</span><strong>{money(quote.subtotal)}</strong></div>
              {quote.discount > 0 && (
                <div className="afsana-cart-savings">
                  <span>Savings &amp; discount</span><strong>−{money(quote.discount)}</strong>
                </div>
              )}
              <div>
                <span>Express courier</span>
                <strong>{quote.shipping === 0 ? <em>Complimentary</em> : money(quote.shipping)}</strong>
              </div>
              <div className="afsana-cart-grand-total">
                <span>Estimated total</span><strong>{money(quote.total)}</strong>
              </div>
            </div>

            <div className="afsana-cart-actions">
              <button type="button" className="afsana-cart-checkout" onClick={continueToCheckout}>
                Continue to delivery details <ArrowRight aria-hidden="true" />
              </button>
              <button
                type="button"
                className="afsana-cart-view-full"
                onClick={() => { closeDrawer(); navigate('/cart'); }}
              >
                View full bag details
              </button>
            </div>
            <p className="afsana-cart-next-step">
              <ShieldCheck aria-hidden="true" />
              Next, you’ll add your contact details, delivery address and payment method.
            </p>
          </footer>
        )}
      </aside>
    </div>
  );
}
