import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import { useCustomer } from '../../customer/CustomerAuthContext';
import { Container } from '../ui';
import { purchaseRewardApi } from '../../services';
import useTitle from '../useTitle';
import './PrivilegePage.css';

const VIDEO = 'https://videos.pexels.com/video-files/853801/853801-hd_1920_1080_30fps.mp4';
const POSTER = 'https://images.unsplash.com/photo-1615634260167-c8cdede054de?auto=format&fit=crop&w=1440&q=74';

const dateLabel = (value) => value
  ? new Date(value).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })
  : '';

export default function PrivilegePage() {
  useTitle('AFSANA Privilege Card', { description: 'Activate your AFSANA purchase reward and access your private fragrance privilege.' });
  const { status: customerStatus } = useCustomer();
  const [form, setForm] = useState({ orderNumber: '', email: '', otp: '' });
  const [stage, setStage] = useState('request');
  const [reward, setReward] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [opened, setOpened] = useState(false);
  const [copied, setCopied] = useState(false);
  const [typedText, setTypedText] = useState('');

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  // Reveal only the tier that is valid on the day the customer opens the card.
  const currentOffer = useMemo(() => {
    if (!reward) return null;
    const now = Date.now();
    const first = reward.first30Days;
    const second = reward.days31To45;
    if (first?.code && first.endsAt && now < new Date(first.endsAt).getTime()) return first;
    if (second?.code && second.startsAt && second.endsAt &&
      now >= new Date(second.startsAt).getTime() && now < new Date(second.endsAt).getTime()) return second;
    return null;
  }, [reward]);

  const signInMessage = customerStatus === 'authed'
    ? 'YOU ARE SIGNED IN. USE THE SAME ACCOUNT LINKED TO YOUR ORIGINAL ORDER.'
    : 'SIGN IN WITH THE ACCOUNT LINKED TO YOUR ORIGINAL ORDER TO USE THIS REWARD.';

  useEffect(() => {
    if (!opened) {
      setTypedText('');
      return undefined;
    }
    let position = 0;
    setTypedText('');
    const timer = window.setInterval(() => {
      position += 1;
      setTypedText(signInMessage.slice(0, position));
      if (position >= signInMessage.length) window.clearInterval(timer);
    }, 28);
    return () => window.clearInterval(timer);
  }, [opened, signInMessage]);

  const requestCode = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await purchaseRewardApi.requestActivation({
        orderNumber: form.orderNumber.trim().toUpperCase(),
        email: form.email.trim().toLowerCase(),
      });
      setStage('verify');
      setNotice(result?.message || 'The verification email request was accepted. Check Inbox, Spam and Promotions.');
    } catch (err) {
      setError(err.status === 429
        ? 'Please wait before requesting another code.'
        : err.message || 'We could not verify these details.');
    } finally {
      setBusy(false);
    }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await purchaseRewardApi.verifyActivation({
        orderNumber: form.orderNumber.trim().toUpperCase(),
        email: form.email.trim().toLowerCase(),
        otp: form.otp.trim(),
      });
      setReward(result.reward);
      setOpened(false);
      setCopied(false);
      setStage('active');
    } catch (err) {
      setError(err.status === 429
        ? 'Too many incorrect attempts. Request a new code.'
        : err.message || 'The verification code could not be confirmed.');
    } finally {
      setBusy(false);
    }
  };

  const copyReward = async () => {
    if (!currentOffer?.code) return;
    try {
      await navigator.clipboard.writeText(currentOffer.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
      setError('Copy is unavailable in this browser. Select the code and copy it manually.');
    }
  };

  return (
    <main className="privilege-page">
      <section className="privilege-hero">
        <video className="privilege-hero-video" autoPlay muted loop playsInline preload="metadata" poster={POSTER} aria-hidden="true">
          <source src={VIDEO} type="video/mp4" />
        </video>
        <div className="privilege-hero-overlay" aria-hidden="true" />
        <div className="privilege-hero-light" aria-hidden="true" />
        <Container className="privilege-hero-content">
          <p className="privilege-brand-line">AFSANA · THE ART OF SCENT</p>
          <h1>The Privilege Card</h1>
          <p className="privilege-hero-description">
            A private thank-you for choosing AFSANA. Activate the reward linked to your delivered purchase.
          </p>
          <div className="privilege-breadcrumb">
            <Link to="/">Home</Link><span>/</span><span>Privilege</span>
          </div>
        </Container>
      </section>

      <section className="privilege-content-section">
        <Container className="privilege-content">
          <aside className="privilege-journey">
            <p className="privilege-section-eyebrow">Your reward journey</p>
            <div className="privilege-steps">
              <div className="privilege-step">
                <span className="privilege-step-number">01</span>
                <div><h2>Verify your purchase</h2><p>Use the order number and email from your checkout.</p></div>
              </div>
              <div className="privilege-step">
                <span className="privilege-step-number">02</span>
                <div><h2>Activate your card</h2><p>Confirm the one-time code sent to your email.</p></div>
              </div>
              <div className="privilege-step">
                <span className="privilege-step-number">03</span>
                <div><h2>Enjoy your privilege</h2><p>20% for 30 days, then 15% for the next 15 days.</p></div>
              </div>
            </div>
            <div className="privilege-one-reward">
              <div className="privilege-one-reward-heading">
                <ShieldCheck size={16} /><span>One purchase · One reward</span>
              </div>
              <p>Each delivered purchase has its own reward cycle. Scanning the same QR again will not create another reward.</p>
            </div>
          </aside>

          <section className="privilege-form-card" aria-label="Activate your reward">
            {stage !== 'active' ? (
              <>
                <div className="privilege-form-heading">
                  <Gift size={17} />
                  <span>Activate your reward</span>
                </div>
                <h2>{stage === 'request' ? 'Welcome to your privilege.' : 'Enter your verification code.'}</h2>
                <p className="privilege-form-intro">
                  {stage === 'request'
                    ? 'Enter the details used when placing your AFSANA order.'
                    : 'Enter the six-digit code sent to your checkout email. It is valid for 10 minutes. Check Spam or Promotions if it is not visible.'}
                </p>

                {stage === 'request' ? (
                  <form onSubmit={requestCode} className="privilege-form">
                    <label className="privilege-field">
                      <span>Order number</span>
                      <input required value={form.orderNumber} onChange={(event) => update('orderNumber', event.target.value)} placeholder="AFS-000123" autoComplete="off" />
                    </label>
                    <label className="privilege-field">
                      <span>Email used at checkout</span>
                      <input required type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="you@example.com" autoComplete="email" />
                    </label>
                    <button disabled={busy} className="privilege-submit-button">
                      {busy ? 'Sending code…' : 'Send verification code'}<ArrowRight size={16} />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={verifyCode} className="privilege-form">
                    <label className="privilege-field">
                      <span>Six-digit code</span>
                      <input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.otp} onChange={(event) => update('otp', event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" className="privilege-otp-input" />
                    </label>
                    <button disabled={busy || form.otp.length !== 6} className="privilege-submit-button">
                      {busy ? 'Verifying…' : 'Activate privilege'}<ArrowRight size={16} />
                    </button>
                    <button type="button" onClick={() => { setStage('request'); setForm((current) => ({ ...current, otp: '' })); setError(''); setNotice(''); }} className="privilege-back-button">
                      Back to order details
                    </button>
                  </form>
                )}
                {notice && <p role="status" className="privilege-notice">{notice}</p>}
                {error && <p role="alert" className="privilege-error">{error}</p>}
              </>
            ) : (
              <div className="privilege-activated">
                <span className="privilege-activated-icon"><Check size={20} /></span>
                <p className="privilege-form-heading">Privilege activated</p>
                <h2>Your AFSANA reward is ready.</h2>
                <p>Order {reward?.orderNumber} · Activated {dateLabel(reward?.activatedAt)} · Expires {dateLabel(reward?.expiresAt)}</p>
              </div>
            )}
          </section>
        </Container>
      </section>

      {stage === 'active' && (
        <div className="privilege-reveal-backdrop" role="dialog" aria-modal="true" aria-labelledby="privilege-reveal-title">
          <div className="privilege-reveal-panel">
            {!opened ? (
              <>
                <p className="privilege-reveal-brand">AFSANA · THE ART OF SCENT</p>
                <h2 id="privilege-reveal-title">Your AFSANA reward is ready.</h2>
                <button type="button" className="privilege-mystery-button" onClick={() => setOpened(true)} aria-label="Open your AFSANA reward">
                  <span className="privilege-gift-scene" aria-hidden="true">
                    <i className="privilege-gift-glow" />
                    <i className="privilege-gift-shadow" />
                    <i className="privilege-gift-body" />
                    <i className="privilege-gift-lid" />
                    <i className="privilege-gift-ribbon" />
                    <i className="privilege-gift-bow privilege-gift-bow-left" />
                    <i className="privilege-gift-bow privilege-gift-bow-right" />
                    <i className="privilege-gift-seal">A</i>
                    <i className="privilege-gift-spark gift-spark-one">✦</i>
                    <i className="privilege-gift-spark gift-spark-two">✧</i>
                    <i className="privilege-gift-spark gift-spark-three">✦</i>
                  </span>
                  <span className="privilege-mystery-action">Open your reward <ArrowRight size={15} /></span>
                </button>
              </>
            ) : (
              <div className="privilege-opened-content">
                <div className="privilege-opened-mark"><Sparkles size={19} /></div>
                <p className="privilege-reveal-brand">AFSANA · THE ART OF SCENT</p>
                <h2 id="privilege-reveal-title">Your AFSANA reward</h2>
                {currentOffer ? (
                  <div className="privilege-coupon-ticket">
                    <strong className="privilege-ticket-percent">{currentOffer.percent}<small>% OFF</small></strong>
                    <span className="privilege-ticket-caption">Privilege code</span>
                    <div className="privilege-ticket-code-row">
                      <code>{currentOffer.code}</code>
                      <button type="button" onClick={copyReward} className="privilege-copy-button">
                        {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <span className="privilege-ticket-validity">Valid until {dateLabel(currentOffer.endsAt)}</span>
                  </div>
                ) : (
                  <p className="privilege-reveal-copy">This reward window has ended. Please contact AFSANA customer care.</p>
                )}
                <p className="privilege-typewriter" aria-live="polite">{typedText}<span className="privilege-cursor">|</span></p>
                {customerStatus === 'authed' ? (
                  <Link to="/cart" className="privilege-signin-button">Continue to cart <ArrowRight size={15} /></Link>
                ) : (
                  <div className="privilege-account-actions">
                    <Link to="/login" state={{ from: '/cart' }} className="privilege-signin-button">Sign in <ArrowRight size={15} /></Link>
                    <Link to="/register" state={{ from: '/cart' }} className="privilege-create-account">Create an account</Link>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
