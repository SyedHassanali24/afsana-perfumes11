import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, Copy, Gift, LockKeyhole, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { useCustomer } from '../../customer/CustomerAuthContext';
import { Container } from '../ui';
import { purchaseRewardApi } from '../../services';
import useTitle from '../useTitle';
import './PrivilegePage.css';

const VIDEO = 'https://videos.pexels.com/video-files/853801/853801-hd_1920_1080_30fps.mp4';
const POSTER = 'https://images.unsplash.com/photo-1615634260167-c8cdede054de?auto=format&fit=crop&w=1440&q=74';
const dateLabel = (value) => value ? new Date(value).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

export default function PrivilegePage() {
  useTitle('The AFSANA Privilege', { description: 'A private AFSANA thank-you. Verify your delivered purchase and reveal your personal reward.' });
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

  const currentOffer = useMemo(() => {
    if (!reward) return null;
    const now = Date.now();
    const first = reward.first30Days;
    const second = reward.days31To45;
    if (first?.code && first.endsAt && now < new Date(first.endsAt).getTime()) return first;
    if (second?.code && second.startsAt && second.endsAt && now >= new Date(second.startsAt).getTime() && now < new Date(second.endsAt).getTime()) return second;
    return null;
  }, [reward]);

  const signInMessage = customerStatus === 'authed'
    ? 'YOU ARE SIGNED IN. USE THE SAME AFSANA ACCOUNT LINKED TO YOUR ORIGINAL PURCHASE AT CHECKOUT.'
    : customerStatus === 'loading'
      ? 'CHECKING YOUR SIGN-IN STATUS…'
      : 'SIGN IN TO YOUR AFSANA ACCOUNT TO REDEEM THIS PRIVATE REWARD AT CHECKOUT.';

  useEffect(() => {
    if (!opened) { setTypedText(''); return undefined; }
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
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await purchaseRewardApi.requestActivation({ orderNumber: form.orderNumber.trim().toUpperCase(), email: form.email.trim().toLowerCase() });
      setStage('verify');
      setNotice(result?.message || 'Your verification email is on its way. Check Inbox, Spam and Promotions.');
    } catch (err) {
      setError(err.status === 429 ? 'Please wait one minute before requesting another code.' : err.message || 'We could not verify these order details.');
    } finally { setBusy(false); }
  };

  const verifyCode = async (event) => {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await purchaseRewardApi.verifyActivation({ orderNumber: form.orderNumber.trim().toUpperCase(), email: form.email.trim().toLowerCase(), otp: form.otp.trim() });
      setReward(result.reward);
      setOpened(false);
      setCopied(false);
      setStage('active');
    } catch (err) {
      setError(err.status === 429 ? 'Too many incorrect attempts. Request a new verification code.' : err.message || 'The verification code could not be confirmed.');
    } finally { setBusy(false); }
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
    <main className="privilege-experience">
      <section className="privilege-scene">
        <video className="privilege-video" autoPlay muted loop playsInline preload="metadata" poster={POSTER} aria-hidden="true">
          <source src={VIDEO} type="video/mp4" />
        </video>
        <div className="privilege-video-shade" aria-hidden="true" />
        <div className="privilege-light privilege-light-one" aria-hidden="true" />
        <div className="privilege-light privilege-light-two" aria-hidden="true" />
        <Container className="privilege-container relative z-10 max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
          <header className="privilege-heading mx-auto max-w-3xl text-center">
            <div className="privilege-mark"><span>A</span><i /></div>
            <p className="privilege-kicker">AFSANA · THE ART OF SCENT</p>
            <p className="privilege-overline">A PRIVATE THANK-YOU, SEALED FOR YOU</p>
            <h1 className="privilege-title">Welcome to the<em>privileged side.</em></h1>
            <p className="privilege-intro">Your delivered purchase holds a little something special. Verify your order, then discover the reward reserved in your name.</p>
            <div className="privilege-rule"><span /><Sparkles size={13} /><span /></div>
          </header>

          <div className="privilege-layout">
            <aside className="privilege-story">
              <p className="privilege-section-label">THE PRIVATE RITUAL</p>
              <h2>Some things are<br /><em>better unveiled.</em></h2>
              <p className="privilege-story-copy">A personal gesture from AFSANA — created for the people who make our story their own.</p>
              <div className="privilege-steps">
                <div className="privilege-step"><span>01</span><div><strong>Verify your purchase</strong><small>Use the order number and email from your checkout.</small></div></div>
                <div className="privilege-step"><span>02</span><div><strong>Open your mystery gift</strong><small>Your private reward appears after email verification.</small></div></div>
                <div className="privilege-step"><span>03</span><div><strong>Make it yours</strong><small>Your eligible offer is selected automatically for today.</small></div></div>
              </div>
              <div className="privilege-assurance"><ShieldCheck size={17} /><div><strong>ONE PURCHASE · ONE PRIVATE REWARD</strong><small>Every eligible delivered purchase has its own reward. Re-scanning the same card never creates a second reward.</small></div></div>
            </aside>

            <section className="privilege-form-card" aria-label="Activate your AFSANA privilege">
              {stage !== 'active' ? (
                <>
                  <div className="privilege-card-topline">
                    <span className="privilege-card-icon"><Gift size={17} /></span>
                    <span>{stage === 'request' ? 'YOUR REWARD IS WAITING' : 'ONE LAST STEP'}</span>
                    <span className="privilege-card-step">{stage === 'request' ? '01 / 02' : '02 / 02'}</span>
                  </div>
                  <h2>{stage === 'request' ? 'Let’s find your order.' : 'Confirm it’s really you.'}</h2>
                  <p className="privilege-form-description">{stage === 'request' ? 'Enter the details used when placing your AFSANA order. We’ll send a secure one-time code to your checkout email.' : 'A six-digit code has been sent to your checkout email. It remains valid for 10 minutes.'}</p>
                  {stage === 'request' ? (
                    <form onSubmit={requestCode} className="privilege-form">
                      <label className="privilege-field"><span>ORDER NUMBER</span><input required value={form.orderNumber} onChange={(event) => update('orderNumber', event.target.value)} placeholder="AFS-000123" autoComplete="off" /></label>
                      <label className="privilege-field"><span>EMAIL USED AT CHECKOUT</span><input required type="email" value={form.email} onChange={(event) => update('email', event.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
                      <button disabled={busy} className="privilege-primary-button">{busy ? 'SENDING SECURE CODE…' : 'SEND VERIFICATION CODE'}<ArrowRight size={15} /></button>
                    </form>
                  ) : (
                    <form onSubmit={verifyCode} className="privilege-form">
                      <div className="privilege-email-note"><Mail size={16} /><span>CODE SENT TO <strong>{form.email}</strong></span></div>
                      <label className="privilege-field"><span>SIX-DIGIT VERIFICATION CODE</span><input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.otp} onChange={(event) => update('otp', event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" className="privilege-otp-input" /></label>
                      <button disabled={busy || form.otp.length !== 6} className="privilege-primary-button">{busy ? 'VERIFYING YOUR PURCHASE…' : 'VERIFY & CONTINUE'}<ArrowRight size={15} /></button>
                      <button type="button" onClick={() => { setStage('request'); setForm((current) => ({ ...current, otp: '' })); setError(''); setNotice(''); }} className="privilege-back-button">Back to order details</button>
                    </form>
                  )}
                  <div className="privilege-signin-hint"><LockKeyhole size={15} /><span>Sign in to your AFSANA account will be required to redeem your reward at checkout.</span></div>
                  {notice && <p role="status" className="privilege-notice">{notice}</p>}
                  {error && <p role="alert" className="privilege-error">{error}</p>}
                </>
              ) : (
                <div className="privilege-verified-state">
                  <span className="privilege-success-mark"><CheckCircle2 size={25} /></span>
                  <p className="privilege-section-label">PURCHASE VERIFIED</p>
                  <h2>Your surprise<br /><em>is ready.</em></h2>
                  <p>Order {reward?.orderNumber} has been verified. Your private reward is sealed and waiting to be opened.</p>
                  <div className="privilege-seal-line"><span /><Sparkles size={13} /><span /></div>
                  <p className="privilege-small-note">Your personal offer is selected by the date you redeem it — only the currently valid reward will be shown.</p>
                </div>
              )}
            </section>
          </div>

          <footer className="privilege-footer-note">
            <span>CRAFTED FOR MEMORIES</span><span>THE ART OF SCENT · AFSANA</span>
            <Link to="/shop">EXPLORE THE COLLECTION <ArrowRight size={12} /></Link>
          </footer>
        </Container>
      </section>

      {stage === 'active' && (
        <div className="privilege-reveal-backdrop" role="dialog" aria-modal="true" aria-labelledby="privilege-reveal-title">
          <div className="privilege-reveal-glow" aria-hidden="true" />
          <div className="privilege-reveal-panel">
            {!opened ? (
              <>
                <p className="privilege-reveal-eyebrow">A PERSONAL GIFT FROM AFSANA</p>
                <h2 id="privilege-reveal-title">A little mystery.<br /><em>A lovely surprise.</em></h2>
                <p className="privilege-reveal-copy">Your purchase has been verified. Your private reward is waiting inside.</p>
                <button type="button" className="privilege-mystery-button" onClick={() => setOpened(true)} aria-label="Open your AFSANA mystery gift">
                  <span className="privilege-gift-scene" aria-hidden="true">
                    <i className="privilege-gift-aura" /><i className="privilege-gift-shadow" /><i className="privilege-gift-body" />
                    <i className="privilege-gift-lid" /><i className="privilege-gift-ribbon" />
                    <i className="privilege-gift-bow privilege-gift-bow-left" /><i className="privilege-gift-bow privilege-gift-bow-right" />
                    <i className="privilege-gift-seal">A</i>
                    <i className="privilege-gift-spark gift-spark-one">✦</i><i className="privilege-gift-spark gift-spark-two">✧</i><i className="privilege-gift-spark gift-spark-three">✦</i>
                  </span>
                  <span className="privilege-mystery-action">TAP TO UNSEAL YOUR GIFT <ArrowRight size={14} /></span>
                </button>
                <p className="privilege-reveal-footnote">ONE REWARD · CREATED FOR YOUR ORDER</p>
              </>
            ) : (
              <div className="privilege-opened-content">
                <div className="privilege-opened-flare"><Sparkles size={19} /></div>
                <p className="privilege-reveal-eyebrow">THE SEAL HAS BEEN OPENED</p>
                <h2 id="privilege-reveal-title">Just for you.</h2>
                {currentOffer ? (
                  <div className="privilege-coupon-ticket">
                    <span className="privilege-ticket-label">YOUR PRIVATE AFSANA PRIVILEGE</span>
                    <strong className="privilege-ticket-percent">{currentOffer.percent}<small>% OFF</small></strong>
                    <span className="privilege-ticket-caption">A little something for your next signature scent.</span>
                    <div className="privilege-ticket-code-row">
                      <code>{currentOffer.code}</code>
                      <button type="button" onClick={copyReward} className="privilege-copy-button">{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'COPIED' : 'COPY'}</button>
                    </div>
                    <span className="privilege-ticket-validity">VALID UNTIL {dateLabel(currentOffer.endsAt)}</span>
                  </div>
                ) : (
                  <p className="privilege-reveal-copy">This reward window has ended. Please contact AFSANA customer care for help.</p>
                )}
                <p className="privilege-typewriter" aria-live="polite">{typedText}<span className="privilege-cursor">|</span></p>
                {customerStatus === 'authed' ? (
                  <Link to="/cart" className="privilege-redeem-button">CONTINUE TO YOUR CART <ArrowRight size={15} /></Link>
                ) : (
                  <div className="privilege-account-actions">
                    <Link to="/login" state={{ from: '/cart' }} className="privilege-redeem-button">SIGN IN TO REDEEM <ArrowRight size={15} /></Link>
                    <Link to="/register" state={{ from: '/cart' }} className="privilege-create-account">NEW TO AFSANA? CREATE AN ACCOUNT</Link>
                  </div>
                )}
                <p className="privilege-reveal-footnote">USE THE SAME ACCOUNT LINKED TO YOUR ORIGINAL PURCHASE</p>
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
