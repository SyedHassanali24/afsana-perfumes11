import { useState } from "react";
import { ArrowUpRight, Eye, EyeOff, LockKeyhole } from "lucide-react";
import Button from "../../admin/components/Button";
import { Field, Input } from "../../admin/components/FormFields";

const PORTAL_INPUT =
  "block w-full rounded-xl border border-[#e6e1f0] bg-[#fbfaff] px-4 py-3.5 text-sm text-[#21183b] placeholder:text-[#aaa2b8] outline-none transition duration-200 focus:border-[#7958df] focus:bg-white focus:ring-4 focus:ring-[#7958df]/10";

/** `onSubmit(current, next)` should call the API and throw on failure. `min` = minimum length shown to the user. */
export default function ChangePasswordForm({ onSubmit, onDone, min = 10, variant = "default" }) {
  const [v, setV] = useState({ current: "", next: "", again: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState({ current: false, next: false, again: false });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (v.next.length < min || !/[A-Za-z]/.test(v.next) || !/\\d/.test(v.next)) return setError(`New password needs at least ${min} characters, with letters and numbers.`);
    if (v.next !== v.again) return setError("The two new passwords don't match.");
    setBusy(true);
    try { await onSubmit(v.current, v.next); setV({ current: "", next: "", again: "" }); onDone?.(); }
    catch (err) { setError(err.details?.[0]?.message || err.message); }
    finally { setBusy(false); }
  };

  if (variant === "portal") {
    const portalField = (key, label, autoComplete, placeholder, hint) => (
      <label key={key} className="block text-xs font-semibold text-[#4c4261]">
        {label}
        <span className="relative mt-2 block">
          <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#9a8fb0]" size={17} />
          <input
            type={visible[key] ? "text" : "password"}
            autoComplete={autoComplete}
            required
            value={v[key]}
            onChange={set(key)}
            placeholder={placeholder}
            className={PORTAL_INPUT + " pl-11 pr-12"}
          />
          <button
            type="button"
            aria-label={visible[key] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            onClick={() => setVisible((state) => ({ ...state, [key]: !state[key] }))}
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[#9288a4] transition hover:bg-[#f0ebff] hover:text-[#5e43a8]"
          >
            {visible[key] ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </span>
        {hint && <span className="mt-2 block text-[11px] font-normal leading-5 text-[#898196]">{hint}</span>}
      </label>
    );

    return (
      <form onSubmit={submit} className="space-y-5">
        {portalField("current", "Current password", "current-password", "Enter your temporary password")}
        {portalField("next", "New password", "new-password", "Create a new password", `At least ${min} characters, including letters and numbers.`)}
        {portalField("again", "Confirm new password", "new-password", "Enter your new password again")}
        {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-xs leading-5 text-[#a33c51]">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="group relative mt-1 flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-[#38236f] via-[#583ca5] to-[#7554d0] px-5 py-4 text-sm font-bold tracking-wide text-white shadow-[0_12px_28px_rgba(80,55,145,.22)] transition duration-300 hover:-translate-y-0.5 hover:shadow-[0_17px_34px_rgba(80,55,145,.30)] disabled:cursor-wait disabled:opacity-60"
        >
          <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/15 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          <span className="relative">{busy ? "Saving…" : "Change password"}</span>
          {!busy && <ArrowUpRight className="relative transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" size={17} />}
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label="Current password"><Input type="password" autoComplete="current-password" required value={v.current} onChange={set("current")} /></Field>
      <Field label="New password" hint={`At least ${min} characters, letters and numbers`}><Input type="password" autoComplete="new-password" required value={v.next} onChange={set("next")} /></Field>
      <Field label="Repeat new password"><Input type="password" autoComplete="new-password" required value={v.again} onChange={set("again")} /></Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Saving…" : "Change password"}</Button>
    </form>
  );
}
