import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Gift, ShieldCheck, Sparkles } from 'lucide-react';
import { Container } from '../ui';
import { purchaseRewardApi } from '../../services';
import useTitle from '../useTitle';

const dateLabel = (value) => value ? new Date(value).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

function CodeCard({ label, percent, code, detail }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { setCopied(false); }
  };
  return (
    <div className="rounded-2xl border border-[#b89b6a]/30 bg-[#17131d] p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[.24em] text-[#c6aa7b]">{label}</p>
          <p className="mt-2 font-display text-4xl text-[#fff8ec]">{percent}% <span className="text-base">OFF</span></p>
        </div>
        <Gift className="h-5 w-5 text-[#c6aa7b]" />
      </div>
      <p className="mt-3 text-xs text-white/55">{detail}</p>
      <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/25 px-3 py-3">
        <code className="min-w-0 break-all text-sm font-semibold tracking-[.12em] text-[#fff8ec]">{code}</code>
        <button type="button" onClick={copy} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#b89b6a]/35 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[#876844] hover:bg-[#b89b6a]/10">
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export default function PrivilegePage() {
  useTitle('AFSANA Privilege Card', { description: 'Activate your AFSANA purchase reward and access your private fragrance privilege.' });
  const [form, setForm] = useState({ orderNumber: '', email: '', otp: '' });
  const [stage, setStage] = useState('request');
  const [reward, setReward] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const requestCode = async (event) => {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await purchaseRewardApi.requestActivation({ orderNumber: form.orderNumber.trim().toUpperCase(), email: form.email.trim().toLowerCase() });
      setStage('verify');
      setNotice(result?.message || 'The verification email request was accepted. Check Inbox, Spam and Promotions.');
    } catch (err) {
      setError(err.status === 429 ? 'Please wait before requesting another code.' : err.message || 'We could not verify these details.');
    } finally { setBusy(false); }
  };
  const verifyCode = async (event) => {
    event.preventDefault();
    setError(''); setNotice(''); setBusy(true);
    try {
      const result = await purchaseRewardApi.verifyActivation({ orderNumber: form.orderNumber.trim().toUpperCase(), email: form.email.trim().toLowerCase(), otp: form.otp.trim() });
      setReward(result.reward);
      setStage('active');
      setNotice('Your AFSANA privilege reward is now active.');
    } catch (err) {
      setError(err.status === 429 ? 'Too many incorrect attempts. Request a new code.' : err.message || 'The verification code could not be confirmed.');
    } finally { setBusy(false); }
  };

  return (
    <div className="bg-[#f5f0e8] pb-12 text-[#261d2b]">
      <section className="relative isolate overflow-hidden border-b border-[#b89b6a]/30 bg-[radial-gradient(ellipse_at_50%_0%,rgba(196,164,112,.24),transparent_58%),linear-gradient(135deg,#302039,#1c1424_68%,#120e18)]">
        <Container className="py-12 text-center sm:py-16">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#b89b6a]/45 bg-[#b89b6a]/10 text-[#876844]"><Sparkles className="h-5 w-5" /></div>
          <p className="mt-5 text-[10px] font-semibold uppercase tracking-[.34em] text-[#c6aa7b]">AFSANA · THE ART OF SCENT</p>
          <h1 className="mt-4 font-display text-4xl leading-tight text-[#fff8ec] sm:text-6xl">The Privilege Card</h1>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-7 text-[#e7dce9]/85">A private thank-you for choosing AFSANA. Activate the reward linked to your delivered purchase.</p>
          <div className="mt-7 flex items-center justify-center gap-2 text-[11px] text-[#d8cbdc]/75"><Link to="/" className="hover:text-[#876844]">Home</Link><span>/</span><span className="text-[#876844]">Privilege</span></div>
        </Container>
      </section>

      <Container className="max-w-5xl px-4 pt-8 sm:px-6 sm:pt-10">
        <div className="grid grid-cols-1 gap-5 min-[1100px]:grid-cols-[.9fr_1.1fr]">
          <aside className="rounded-2xl border border-[#c6ad87] bg-[#eee6da] p-5 text-[#2b2230] shadow-[0_14px_40px_rgba(48,32,57,.08)] sm:p-7">
            <p className="text-[10px] font-semibold uppercase tracking-[.25em] text-[#876844]">Your reward journey</p>
            <div className="mt-6 space-y-6">
              <div className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#b89b6a]/40 text-xs text-[#876844]">01</span><div><p className="text-sm font-semibold">Verify your purchase</p><p className="mt-1 text-xs leading-5 text-[#716777]">Use the order number and email from your checkout.</p></div></div>
              <div className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#b89b6a]/40 text-xs text-[#876844]">02</span><div><p className="text-sm font-semibold">Activate your card</p><p className="mt-1 text-xs leading-5 text-[#716777]">Confirm the one-time code sent to your email.</p></div></div>
              <div className="flex gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#b89b6a]/40 text-xs text-[#876844]">03</span><div><p className="text-sm font-semibold">Enjoy your privilege</p><p className="mt-1 text-xs leading-5 text-[#716777]">30% for 30 days, then 15% for the next 15 days.</p></div></div>
            </div>
            <div className="mt-8 rounded-xl border border-[#d5c5ad] bg-[#f8f4ed] p-4">
              <div className="flex items-center gap-2 text-[#876844]"><ShieldCheck className="h-4 w-4" /><span className="text-[10px] font-semibold uppercase tracking-wider">One purchase · One reward</span></div>
              <p className="mt-2 text-xs leading-5 text-[#716777]">Each delivered purchase has its own reward cycle. Scanning the same QR again will not create another reward.</p>
            </div>
          </aside>

          <section className="rounded-2xl border border-[#d4c2a7] bg-[#fffdf9] p-5 text-[#261d2b] shadow-[0_18px_48px_rgba(48,32,57,.12)] sm:p-8">
            {stage !== 'active' ? (
              <>
                <div className="flex items-center gap-2 text-[#8b6b3f]"><Gift className="h-4 w-4" /><p className="text-[10px] font-semibold uppercase tracking-[.24em]">Activate your reward</p></div>
                <h2 className="mt-3 font-display text-3xl">{stage === 'request' ? 'Welcome to your privilege.' : 'Enter your verification code.'}</h2>
                <p className="mt-2 text-sm leading-6 text-[#655b69]">{stage === 'request' ? 'Enter the details used when placing your AFSANA order.' : 'Enter the six-digit code sent to your checkout email. It is valid for 10 minutes. Check Spam or Promotions if it is not visible.'}</p>
                {stage === 'request' ? (
                  <form onSubmit={requestCode} className="mt-7 space-y-4">
                    <label className="block"><span className="mb-2 block text-[10px] font-semibold uppercase tracking-[.16em] text-[#574b5d]">Order number</span><input required value={form.orderNumber} onChange={(e) => update('orderNumber', e.target.value)} placeholder="AFS-000123" autoComplete="off" className="h-12 w-full rounded-xl border border-[#d6c9b8] bg-[#fffefa] px-4 text-sm outline-none transition focus:border-[#9c7a4d] focus:ring-2 focus:ring-[#9c7a4d]/15" /></label>
                    <label className="block"><span className="mb-2 block text-[10px] font-semibold uppercase tracking-[.16em] text-[#574b5d]">Email used at checkout</span><input required type="email" value={form.email} onChange={(e) => update('email', e.target.value)} placeholder="you@example.com" autoComplete="email" className="h-12 w-full rounded-xl border border-[#d6c9b8] bg-[#fffefa] px-4 text-sm outline-none transition focus:border-[#9c7a4d] focus:ring-2 focus:ring-[#9c7a4d]/15" /></label>
                    <button disabled={busy} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#302039] px-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#fff8ec] transition hover:bg-[#493450] disabled:opacity-50">{busy ? 'Sending code…' : 'Send verification code'}<ArrowRight className="h-4 w-4" /></button>
                  </form>
                ) : (
                  <form onSubmit={verifyCode} className="mt-7 space-y-4">
                    <label className="block"><span className="mb-2 block text-[10px] font-semibold uppercase tracking-[.16em] text-[#574b5d]">Six-digit code</span><input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={form.otp} onChange={(e) => update('otp', e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" className="h-14 w-full rounded-xl border border-[#d6c9b8] bg-[#fffefa] px-4 text-center font-mono text-2xl tracking-[.35em] outline-none transition focus:border-[#9c7a4d] focus:ring-2 focus:ring-[#9c7a4d]/15" /></label>
                    <button disabled={busy || form.otp.length !== 6} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#302039] px-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#fff8ec] transition hover:bg-[#493450] disabled:opacity-50">{busy ? 'Verifying…' : 'Activate privilege'}<ArrowRight className="h-4 w-4" /></button>
                    <button type="button" onClick={() => { setStage('request'); setForm((current) => ({ ...current, otp: '' })); setError(''); setNotice(''); }} className="w-full py-2 text-xs font-semibold text-[#765b39] hover:underline">Back to order details</button>
                  </form>
                )}
                {notice && <p role="status" className="mt-4 rounded-xl border border-[#8c774e]/20 bg-[#f1e8d9] px-4 py-3 text-xs text-[#665333]">{notice}</p>}
                {error && <p role="alert" className="mt-4 rounded-xl border border-[#a34d4d]/20 bg-[#f6e5e1] px-4 py-3 text-xs text-[#923d3d]">{error}</p>}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 text-[#7c633e]"><Check className="h-4 w-4" /><p className="text-[10px] font-semibold uppercase tracking-[.24em]">Privilege activated</p></div>
                <h2 className="mt-3 font-display text-3xl">Your AFSANA reward is ready.</h2>
                <p className="mt-2 text-sm leading-6 text-[#655b69]">Order {reward?.orderNumber} · Activated {dateLabel(reward?.activatedAt)} · Expires {dateLabel(reward?.expiresAt)}</p>
                <div className="mt-6 space-y-3">
                  <CodeCard label="First 30 days" percent={30} code={reward?.first30Days?.code} detail={'Valid until ' + dateLabel(reward?.first30Days?.endsAt)} />
                  <CodeCard label="Days 31–45" percent={15} code={reward?.days31To45?.code} detail={'Valid ' + dateLabel(reward?.days31To45?.startsAt) + ' to ' + dateLabel(reward?.days31To45?.endsAt)} />
                </div>
                <p className="mt-4 text-xs leading-5 text-[#655b69]">Only one of these codes can be redeemed. Once used, the alternative code is automatically disabled.</p>
                <Link to="/shop" className="mt-6 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#302039] px-5 text-[10px] font-bold uppercase tracking-[.2em] text-[#fff8ec] transition hover:bg-[#493450]">Explore the collection <ArrowRight className="h-4 w-4" /></Link>
              </>
            )}
          </section>
        </div>
      </Container>
    </div>
  );
}
