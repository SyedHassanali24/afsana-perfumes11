import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, Gift, ArrowRight, Loader2, CheckCircle, Copy, CalendarDays, Sparkles } from 'lucide-react';
import { accountApi } from '../services';
import { useCart } from './CartContext';

const CLAIMED_KEY = 'afsana_welcome_offer_claimed_v1';
const DISMISSED_KEY = 'afsana_welcome_offer_dismissed_v1';
const TWELVE_TWELVE_SEEN_KEY = 'afsana_1212_campaign_seen_2026_v1';
const WELCOME_DELAY_MS = 5000;
const CAMPAIGN_DELAY_MS = 20000;
const SKIP_PATHS = ['/login', '/register', '/forgot-password', '/reset-password', '/checkout'];
const TWELVE_TWELVE_COUPON = 'LUXURY500';

export default function WelcomeOfferPopup() {
  const [mode, setMode] = useState('');
  const [form, setForm] = useState({ email: '', phone: '', marketingConsent: false });
  const [coupon, setCoupon] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const { setCoupon: applyCoupon, couponCode } = useCart();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (SKIP_PATHS.includes(location.pathname) || mode) return undefined;

    let timer;
    let hasWelcomeBeenHandled = false;
    let hasCampaignBeenSeen = false;
    try {
      hasWelcomeBeenHandled =
        localStorage.getItem(CLAIMED_KEY) === '1' ||
        localStorage.getItem(DISMISSED_KEY) === '1';
      hasCampaignBeenSeen = localStorage.getItem(TWELVE_TWELVE_SEEN_KEY) === '1';
    } catch {
      // Timed popups still work when browser storage is unavailable.
    }

    if (hasCampaignBeenSeen) return undefined;

    const delay = hasWelcomeBeenHandled ? CAMPAIGN_DELAY_MS : WELCOME_DELAY_MS;
    timer = window.setTimeout(() => {
      if (hasWelcomeBeenHandled) {
        try { localStorage.setItem(TWELVE_TWELVE_SEEN_KEY, '1'); } catch {}
        setMode('campaign');
      } else {
        setMode('welcome');
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [location.pathname, mode]);

  const dismiss = () => {
    setMode('');
    try { localStorage.setItem(DISMISSED_KEY, '1'); } catch {}
  };

  const dismissCampaign = () => setMode('');

  const submit = async (event) => {
    event.preventDefault();
    setProblem('');
    if (!form.marketingConsent) {
      setProblem('Please agree to receive AFSANA offers to claim your welcome code.');
      return;
    }
    setBusy(true);
    try {
      const result = await accountApi.captureOfferLead({
        email: form.email.trim(),
        phone: form.phone.trim(),
        marketingConsent: true,
        source: `welcome-popup:${location.pathname || '/'}`,
      });
      const code = String(result.couponCode || '').trim().toUpperCase();
      if (!code) throw new Error('Your welcome code could not be created. Please try again.');
      setCoupon(code);
      applyCoupon(code);
      try { localStorage.setItem(CLAIMED_KEY, '1'); } catch {}
    } catch (error) {
      setProblem(error.details?.[0]?.message || error.message || 'Could not claim the offer. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(coupon);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const shopNow = () => {
    setMode('');
    navigate('/shop');
  };

  const claimTwelveTwelveOffer = () => {
    // Keep an already-claimed welcome coupon rather than silently replacing it.
    if (!couponCode) applyCoupon(TWELVE_TWELVE_COUPON);
    setMode('');
    navigate('/shop?campaign=1212');
  };

  if (!mode) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-[#100d24]/75 p-3 backdrop-blur-sm sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          if (mode === 'welcome') dismiss();
          else dismissCampaign();
        }
      }}
    >
      {mode === 'welcome' ? (
        <section
          className="relative my-auto grid w-full max-w-[880px] overflow-hidden rounded-[22px] bg-[#f8f6f1] text-[#17112f] shadow-[0_28px_100px_rgba(0,0,0,.42)] md:grid-cols-[.9fr_1.1fr]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="afsana-welcome-title"
        >
          <div className="relative min-h-[190px] overflow-hidden bg-[#17112f] sm:min-h-[250px] md:min-h-[570px]">
            <img
              src="/afsana-astral-drift-house-hero.webp"
              alt="AFSANA signature fragrance"
              width="900"
              height="1200"
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#100d24]/80 via-[#100d24]/10 to-transparent md:bg-gradient-to-b md:from-[#100d24]/45 md:via-transparent md:to-[#100d24]/65" />
            <div className="absolute bottom-5 left-5 right-5 text-white sm:bottom-7 sm:left-7 sm:right-7">
              <p className="text-xs font-semibold tracking-[.22em] text-[#e8d59b]">AFSANA · THE ART OF SCENT</p>
              <p className="mt-2 max-w-xs font-display text-2xl leading-tight sm:text-3xl">Find the fragrance that feels like you.</p>
            </div>
          </div>

          <div className="relative px-5 pb-6 pt-7 sm:px-8 sm:pb-8 sm:pt-9 md:px-10 md:py-10">
            <button
              type="button"
              onClick={dismiss}
              aria-label="Close welcome offer"
              className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full border border-[#ded9ce] bg-white text-[#17112f] transition hover:bg-[#eee9df] sm:right-5 sm:top-5"
            >
              <X className="h-5 w-5" />
            </button>

            {!coupon ? (
              <>
                <div className="flex items-center gap-2 pr-12 text-sm font-semibold text-[#6e5a2b]">
                  <Gift className="h-5 w-5" />
                  <span>WELCOME OFFER</span>
                </div>
                <h2 id="afsana-welcome-title" className="mt-5 font-display text-[42px] font-medium leading-[.98] tracking-[-.045em] sm:text-[54px]">
                  Enjoy <span className="text-[#8d7131]">10% OFF.</span>
                </h2>
                <p className="mt-4 max-w-md text-base leading-7 text-[#5f5a68]">
                  A welcome gift for discovering your next signature fragrance. Claim your personal code below.
                </p>

                <form onSubmit={submit} className="mt-6 space-y-4">
                  <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-[#28223a]">Email address</span>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      maxLength={200}
                      value={form.email}
                      onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                      placeholder="you@example.com"
                      className="min-h-[52px] w-full rounded-xl border border-[#d9d3c8] bg-white px-4 text-base text-[#17112f] outline-none transition placeholder:text-[#a29baa] focus:border-[#8d7131] focus:ring-2 focus:ring-[#8d7131]/15"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-[#28223a]">WhatsApp / mobile number</span>
                    <input
                      type="tel"
                      required
                      autoComplete="tel"
                      maxLength={18}
                      value={form.phone}
                      onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
                      placeholder="03XX XXXXXXX"
                      className="min-h-[52px] w-full rounded-xl border border-[#d9d3c8] bg-white px-4 text-base text-[#17112f] outline-none transition placeholder:text-[#a29baa] focus:border-[#8d7131] focus:ring-2 focus:ring-[#8d7131]/15"
                    />
                  </label>

                  <label className="flex items-start gap-3 rounded-xl bg-[#efede6] p-3.5">
                    <input
                      type="checkbox"
                      checked={form.marketingConsent}
                      onChange={(event) => setForm((current) => ({ ...current, marketingConsent: event.target.checked }))}
                      className="mt-1 h-4 w-4 accent-[#17112f]"
                    />
                    <span className="text-sm leading-5 text-[#5f5a68]">
                      I agree to receive occasional AFSANA offers and fragrance updates by email or WhatsApp. I can opt out at any time.
                    </span>
                  </label>

                  {problem && <p role="alert" className="rounded-lg bg-[#fff0ee] px-3 py-2.5 text-sm text-[#a03d33]">{problem}</p>}

                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[56px] w-full items-center justify-center gap-3 rounded-xl bg-[#17112f] px-5 text-sm font-bold text-white transition hover:bg-[#30264e] disabled:cursor-wait disabled:opacity-60"
                  >
                    {busy ? <><Loader2 className="h-5 w-5 animate-spin" /> Claiming your offer</> : <>Unlock my 10% code <ArrowRight className="h-5 w-5" /></>}
                  </button>
                </form>
                <p className="mt-4 text-xs leading-5 text-[#817b88]">
                  One use per code · Valid for 7 days · AFSANA perfumes only
                </p>
              </>
            ) : (
              <div className="flex min-h-[390px] flex-col justify-center text-center sm:min-h-[450px]">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#e9e5d9] text-[#6e5a2b]">
                  <CheckCircle className="h-7 w-7" />
                </span>
                <h3 className="mt-5 font-display text-3xl leading-tight text-[#17112f] sm:text-4xl">Your welcome gift is ready.</h3>
                <p className="mt-3 text-base leading-7 text-[#5f5a68]">Your personal 10% code has been added to your basket and is valid for 7 days.</p>
                <div className="mt-6 flex items-center justify-between gap-3 rounded-xl border border-dashed border-[#b9ad8e] bg-white px-4 py-4">
                  <strong className="font-mono text-xl tracking-[.08em] text-[#17112f]">{coupon}</strong>
                  <button type="button" onClick={copyCode} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#ded9ce] bg-[#f8f6f1] px-3 text-sm font-semibold text-[#17112f]">
                    <Copy className="h-4 w-4" />{copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <button type="button" onClick={shopNow} className="mt-6 inline-flex min-h-[56px] w-full items-center justify-center gap-3 rounded-xl bg-[#17112f] px-5 text-sm font-bold text-white transition hover:bg-[#30264e]">
                  Explore fragrances <ArrowRight className="h-5 w-5" />
                </button>
              </div>
            )}
          </div>
        </section>
      ) : (
        <section
          className="relative my-auto grid w-full max-w-[820px] overflow-hidden rounded-[22px] bg-[#17112f] text-white shadow-[0_28px_100px_rgba(0,0,0,.42)] md:grid-cols-[1.05fr_.95fr]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="afsana-1212-title"
        >
          <div className="relative min-h-[210px] overflow-hidden bg-[#17112f] sm:min-h-[270px] md:min-h-[470px]">
            <img
              src="/afsana-astral-drift-house-hero.webp"
              alt="AFSANA fragrance collection"
              width="900"
              height="1200"
              loading="eager"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#100d24]/85 via-[#100d24]/15 to-transparent" />
            <div className="absolute bottom-5 left-5 right-5 sm:bottom-7 sm:left-7">
              <p className="text-xs font-semibold tracking-[.22em] text-[#e8d59b]">AFSANA · LIMITED OFFER</p>
              <p className="mt-2 font-display text-3xl leading-none sm:text-4xl">12.12</p>
            </div>
          </div>

          <div className="relative flex flex-col justify-center px-5 py-7 sm:px-8 sm:py-9 md:px-9">
            <button
              type="button"
              onClick={dismissCampaign}
              aria-label="Close 12.12 offer"
              className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 pr-12 text-sm font-semibold text-[#e8d59b]">
              <CalendarDays className="h-5 w-5" />
              <span>12.12 FRAGRANCE EVENT</span>
            </div>
            <h2 id="afsana-1212-title" className="mt-5 font-display text-[48px] leading-[.95] tracking-[-.04em] sm:text-[58px]">
              A little more luxury.
            </h2>
            <p className="mt-4 text-base leading-7 text-white/75">
              Enjoy <strong className="text-white">PKR 500 OFF</strong> on orders of PKR 4,000 or more with code <strong className="text-[#e8d59b]">LUXURY500</strong>.
            </p>
            <div className="mt-5 flex items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-4 py-3">
              <Sparkles className="h-5 w-5 shrink-0 text-[#e8d59b]" />
              <span className="text-sm leading-5 text-white/80">Tap below and the offer code will be added to your basket.</span>
            </div>
            <button
              type="button"
              onClick={claimTwelveTwelveOffer}
              className="mt-6 inline-flex min-h-[56px] w-full items-center justify-center gap-3 rounded-xl bg-[#e8d59b] px-5 text-sm font-bold text-[#17112f] transition hover:bg-white"
            >
              Claim 12.12 offer <ArrowRight className="h-5 w-5" />
            </button>
            <p className="mt-4 text-xs leading-5 text-white/55">Flat PKR 500 off · Minimum order PKR 4,000 · Subject to coupon validity at checkout</p>
          </div>
        </section>
      )}
    </div>
  );
}
