import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Copy, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import { useCustomer } from '../../customer/CustomerAuthContext';
import { useCart } from '../CartContext';
import { Container } from '../ui';
import { purchaseRewardApi } from '../../services';
import { PRIVILEGE_CMS_DEFAULTS } from '../../services/mappers/cms';
import useCmsPublicContent from '../useCmsPublicContent';
import useTitle from '../useTitle';
import './PrivilegePage.css';

const dateLabel = (value) => value
  ? new Date(value).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' })
  : '';

function readPrivilegePreview() {
  try {
    if (typeof window === 'undefined') return null;
    const query = new URLSearchParams(window.location.search);
    if (query.get('afsanaPreview') !== '1') return null;
    const preview = JSON.parse(window.localStorage.getItem('afsana_cms_preview_v3') || 'null');
    const sections = Array.isArray(preview?.layouts?.privilege) ? preview.layouts.privilege : [];
    return sections.find((section) => section?.type === 'privilege_content') || null;
  } catch {
    return null;
  }
}

export default function PrivilegePage() {
  const { data: cmsData } = useCmsPublicContent();
  const previewSection = useMemo(() => readPrivilegePreview(), []);
  const cmsSection = previewSection || (cmsData?.pageSections?.privilege || [])
    .find((section) => section?.type === 'privilege_content' && section?.isEnabled !== false);
  const content = useMemo(() => ({
    ...PRIVILEGE_CMS_DEFAULTS,
    ...(cmsSection?.config || {}),
  }), [cmsSection]);

  useTitle(content.pageTitle, { description: content.heroDescription });

  const { status: customerStatus } = useCustomer();
  const navigate = useNavigate();
  const { setCoupon } = useCart();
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
    if (second?.code && second.startsAt && second.endsAt &&
      now >= new Date(second.startsAt).getTime() && now < new Date(second.endsAt).getTime()) return second;
    return null;
  }, [reward]);

  const signInMessage = customerStatus === 'authed'
    ? content.signedInMessage
    : content.signInMessage;

  const applyRewardToCart = () => {
    if (!currentOffer?.code) return;
    setCoupon(currentOffer.code);
    navigate(customerStatus === 'authed' ? '/cart' : '/login', { state: { from: '/cart' } });
  };

  useEffect(() => {
    if (!opened) {
      setTypedText('');
      return undefined;
    }
    let position = 0;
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
      setNotice(result?.message || content.codeSentNotice);
    } catch (err) {
      setError(err.status === 429
        ? content.requestRateLimitError
        : err.message || content.requestError);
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
        ? content.verifyRateLimitError
        : err.message || content.verifyError);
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
      setError(content.copyError);
    }
  };

  return (
    <main className="privilege-page">
      <section className="privilege-hero">
        <video
          className="privilege-hero-video"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={content.heroPosterUrl || undefined}
          aria-hidden="true"
        >
          {content.heroVideoUrl && <source src={content.heroVideoUrl} type="video/mp4" />}
        </video>
        <div className="privilege-hero-overlay" aria-hidden="true" />
        <div className="privilege-hero-light" aria-hidden="true" />
        <Container className="privilege-hero-content">
          <p className="privilege-brand-line">{content.brandLabel}</p>
          <h1>{content.pageTitle}</h1>
          <p className="privilege-hero-description">{content.heroDescription}</p>
          <div className="privilege-breadcrumb">
            <Link to="/">{content.breadcrumbHomeLabel}</Link>
            <span>/</span>
            <span>{content.breadcrumbCurrentLabel}</span>
          </div>
        </Container>
      </section>

      <section className="privilege-content-section">
        <Container className="privilege-content">
          <aside className="privilege-journey">
            <p className="privilege-section-eyebrow">{content.journeyHeading}</p>
            <div className="privilege-steps">
              <div className="privilege-step">
                <span className="privilege-step-number">{content.step1Number}</span>
                <div><h2>{content.step1Title}</h2><p>{content.step1Description}</p></div>
              </div>
              <div className="privilege-step">
                <span className="privilege-step-number">{content.step2Number}</span>
                <div><h2>{content.step2Title}</h2><p>{content.step2Description}</p></div>
              </div>
              <div className="privilege-step">
                <span className="privilege-step-number">{content.step3Number}</span>
                <div><h2>{content.step3Title}</h2><p>{content.step3Description}</p></div>
              </div>
            </div>
            <div className="privilege-one-reward">
              <div className="privilege-one-reward-heading">
                <ShieldCheck size={16} /><span>{content.oneRewardHeading}</span>
              </div>
              <p>{content.oneRewardDescription}</p>
            </div>
          </aside>

          <section className="privilege-form-card" aria-label={content.activationLabel}>
            {stage !== 'active' ? (
              <>
                <div className="privilege-form-heading">
                  <Gift size={17} /><span>{content.activationLabel}</span>
                </div>
                <h2>{stage === 'request' ? content.requestTitle : content.verifyTitle}</h2>
                <p className="privilege-form-intro">
                  {stage === 'request' ? content.requestDescription : content.verifyDescription}
                </p>
                {stage === 'request' ? (
                  <form onSubmit={requestCode} className="privilege-form">
                    <label className="privilege-field">
                      <span>{content.orderNumberLabel}</span>
                      <input
                        required
                        value={form.orderNumber}
                        onChange={(event) => update('orderNumber', event.target.value)}
                        placeholder={content.orderNumberPlaceholder}
                        autoComplete="off"
                      />
                    </label>
                    <label className="privilege-field">
                      <span>{content.checkoutEmailLabel}</span>
                      <input
                        required
                        type="email"
                        value={form.email}
                        onChange={(event) => update('email', event.target.value)}
                        placeholder={content.checkoutEmailPlaceholder}
                        autoComplete="email"
                      />
                    </label>
                    <button disabled={busy} className="privilege-submit-button">
                      {busy ? content.requestBusyText : content.requestButtonText}<ArrowRight size={16} />
                    </button>
                  </form>
                ) : (
                  <form onSubmit={verifyCode} className="privilege-form">
                    <label className="privilege-field">
                      <span>{content.otpLabel}</span>
                      <input
                        required
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={form.otp}
                        onChange={(event) => update('otp', event.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder={content.otpPlaceholder}
                        autoComplete="one-time-code"
                        className="privilege-otp-input"
                      />
                    </label>
                    <button disabled={busy || form.otp.length !== 6} className="privilege-submit-button">
                      {busy ? content.verifyBusyText : content.verifyButtonText}<ArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStage('request');
                        setForm((current) => ({ ...current, otp: '' }));
                        setError('');
                        setNotice('');
                      }}
                      className="privilege-back-button"
                    >
                      {content.backButtonText}
                    </button>
                  </form>
                )}
                {notice && <p role="status" className="privilege-notice">{notice}</p>}
                {error && <p role="alert" className="privilege-error">{error}</p>}
              </>
            ) : (
              <div className="privilege-activated">
                <span className="privilege-activated-icon"><Check size={20} /></span>
                <p className="privilege-form-heading">{content.activeLabel}</p>
                <h2>{content.activeTitle}</h2>
                <p>
                  {content.activeOrderPrefix} {reward?.orderNumber} · {content.activatedLabel} {dateLabel(reward?.activatedAt)} · {content.expiresLabel} {dateLabel(reward?.expiresAt)}
                </p>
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
                <p className="privilege-reveal-brand">{content.revealBrandLabel}</p>
                <h2 id="privilege-reveal-title">{content.revealTitle}</h2>
                <button
                  type="button"
                  className="privilege-mystery-button"
                  onClick={() => setOpened(true)}
                  aria-label={content.revealButtonText}
                >
                  <span className="privilege-gift-scene" aria-hidden="true">
                    <i className="privilege-gift-glow" /><i className="privilege-gift-shadow" /><i className="privilege-gift-body" />
                    <i className="privilege-gift-lid" /><i className="privilege-gift-ribbon" />
                    <i className="privilege-gift-bow privilege-gift-bow-left" /><i className="privilege-gift-bow privilege-gift-bow-right" />
                    <i className="privilege-gift-seal">A</i>
                    <i className="privilege-gift-spark gift-spark-one">✦</i><i className="privilege-gift-spark gift-spark-two">✧</i><i className="privilege-gift-spark gift-spark-three">✦</i>
                  </span>
                  <span className="privilege-mystery-action">{content.revealButtonText} <ArrowRight size={15} /></span>
                </button>
              </>
            ) : (
              <div className="privilege-opened-content">
                <div className="privilege-opened-mark"><Sparkles size={19} /></div>
                <p className="privilege-reveal-brand">{content.revealBrandLabel}</p>
                <h2 id="privilege-reveal-title">{content.rewardTitle}</h2>
                {currentOffer ? (
                  <div className="privilege-coupon-ticket">
                    <strong className="privilege-ticket-percent">{currentOffer.percent}<small>% OFF</small></strong>
                    <span className="privilege-ticket-caption">{content.couponCaption}</span>
                    <div className="privilege-ticket-code-row">
                      <code>{currentOffer.code}</code>
                      <button type="button" onClick={copyReward} className="privilege-copy-button">
                        {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? content.copiedButtonText : content.copyButtonText}
                      </button>
                    </div>
                    <span className="privilege-ticket-validity">{content.validityPrefix} {dateLabel(currentOffer.endsAt)}</span>
                  </div>
                ) : <p className="privilege-reveal-copy">{content.expiredRewardText}</p>}
                {error && <p role="alert" className="privilege-error">{error}</p>}
                <p className="privilege-typewriter" aria-live="polite">{typedText}<span className="privilege-cursor">|</span></p>
                {currentOffer?.code ? (
                  <div className="privilege-account-actions">
                    <button type="button" onClick={applyRewardToCart} className="privilege-signin-button">
                      {customerStatus === 'authed' ? 'Apply code to my cart' : 'Sign in & apply code'} <ArrowRight size={15} />
                    </button>
                    {customerStatus !== 'authed' && (
                      <Link to="/register" state={{ from: '/cart' }} className="privilege-create-account">{content.createAccountButtonText}</Link>
                    )}
                  </div>
                ) : (
                  <Link to="/cart" className="privilege-signin-button">{content.continueCartButtonText} <ArrowRight size={15} /></Link>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
