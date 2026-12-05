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
      className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-[#071b2e]/55 p-3 backdrop-blur-md sm:p-6"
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
          className="relative my-auto grid max-h-[92vh] w-full max-w-[940px] overflow-y-auto rounded-[28px] border border-white/85 bg-[linear-gradient(135deg,rgba(242,251,255,.94),rgba(204,235,250,.78)_48%,rgba(246,253,255,.92))] text-[#071d32] shadow-[0_32px_110px_rgba(1,26,48,.42)] backdrop-blur-2xl md:grid-cols-[.95fr_1.05fr]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="afsana-1212-title"
        >
          <div className="relative flex min-h-[300px] items-center justify-center overflow-hidden border-b border-white/70 bg-[radial-gradient(circle_at_25%_12%,rgba(255,255,255,.95),transparent_38%),linear-gradient(145deg,rgba(223,246,255,.7),rgba(174,218,244,.65))] p-3 sm:p-5 md:border-b-0 md:border-r">
            <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,.58),transparent_32%,rgba(255,255,255,.22)_56%,transparent_78%)]" />
            <img
              src="/afsana-12-12-sale.webp"
              alt="AFSANA 12.12 sale poster — PKR 500 off on orders of PKR 4,000 or more with code LUXURY500"
              width="480"
              height="716"
              loading="eager"
              decoding="async"
              className="relative z-[1] h-auto max-h-[58vh] w-auto max-w-full rounded-xl object-contain shadow-[0_18px_48px_rgba(8,35,62,.22)] md:max-h-[82vh]"
            />
          </div>

          <div className="relative flex flex-col justify-center overflow-hidden px-5 py-7 sm:px-8 sm:py-9 md:px-10">
            <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border border-white/70 shadow-[0_0_0_18px_rgba(255,255,255,.18),0_0_0_42px_rgba(255,255,255,.1)]" />
            <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent" />
            <button
              type="button"
              onClick={dismissCampaign}
              aria-label="Close 12.12 offer"
              className="absolute right-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full border border-white/90 bg-white/70 text-[#09243e] shadow-sm backdrop-blur-lg transition hover:bg-white sm:right-5 sm:top-5"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="relative flex items-center gap-2 pr-12">
              <span className="inline-flex items-center gap-2 rounded-full border border-[#e4c532]/70 bg-[#ffe76a] px-3 py-2 text-xs font-extrabold tracking-[.12em] text-[#112a43] shadow-sm">
                <CalendarDays className="h-4 w-4" />
                12.12 FRAGRANCE EVENT
              </span>
            </div>

            <h2 id="afsana-1212-title" className="relative mt-5 font-display text-[44px] font-semibold leading-[.98] tracking-[-.045em] text-[#071d32] sm:text-[56px]">
              12.12 <span className="text-[#1266bd]">SALE</span>
            </h2>
            <p className="relative mt-3 max-w-md text-base font-medium leading-7 text-[#24445f] sm:text-lg">
              Your favourite AFSANA fragrances, with a little extra luxury.
            </p>

            <div className="relative mt-6 rounded-2xl border border-white/90 bg-white/55 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,.95),0_12px_30px_rgba(15,73,112,.08)] backdrop-blur-xl sm:p-5">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-extrabold uppercase tracking-[.16em] text-[#071d32]">Save</span>
                <span className="font-display text-[42px] font-bold leading-none text-[#1266bd] sm:text-[52px]">PKR 500</span>
                <span className="rounded-lg bg-[#ffe76a] px-2.5 py-1 text-sm font-black text-[#142a40]">OFF</span>
              </div>
              <p className="mt-3 text-sm font-bold leading-6 text-[#071d32] sm:text-base">
                On orders of <span className="text-[#1266bd]">PKR 4,000</span> or more
              </p>
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-[#79b8e7]/70 bg-[#e5f5ff]/90 px-4 py-3">
                <span className="text-xs font-extrabold uppercase tracking-[.12em] text-[#24445f]">Offer code</span>
                <strong className="font-mono text-lg font-black tracking-[.1em] text-[#0757a6] sm:text-xl">LUXURY500</strong>
              </div>
            </div>

            <div className="relative mt-5 flex items-start gap-3 rounded-xl border border-white/85 bg-white/40 px-4 py-3 backdrop-blur-lg">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[#1266bd]" />
              <p className="text-sm font-medium leading-6 text-[#24445f]">
                Select the button below to add the offer code and explore the collection.
              </p>
            </div>

            <button
              type="button"
              onClick={claimTwelveTwelveOffer}
              className="relative mt-6 inline-flex min-h-[58px] w-full items-center justify-center gap-3 rounded-xl border border-[#0c4f91] bg-[#1266bd] px-5 text-base font-extrabold text-[#fff06a] shadow-[0_12px_28px_rgba(18,102,189,.26)] transition hover:-translate-y-0.5 hover:bg-[#0c55a3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#071d32]"
            >
              Claim 12.12 offer <ArrowRight className="h-5 w-5" />
            </button>
            <p className="relative mt-4 text-xs font-semibold leading-5 text-[#35536c]">
              Flat PKR 500 off · Minimum order PKR 4,000 · Subject to coupon validity at checkout
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
