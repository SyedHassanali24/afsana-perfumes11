import { Navigate, useNavigate } from "react-router-dom";
import { ArrowUpRight, LockKeyhole, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "./AuthContext";
import { authApi } from "../services";
import ChangePasswordForm from "./ChangePasswordForm";

// Shown when an admin created the account or reset the password: nothing else works until this is done.
export default function ChangePasswordPage() {
  const { status, mustChangePassword, refresh, logout } = useAuth();
  const navigate = useNavigate();
  if (status === "guest") return <Navigate to="/admin/login" replace />;
  if (status === "authed" && !mustChangePassword) return <Navigate to="/admin" replace />;

  return (
    <main className="min-h-screen overflow-hidden bg-[#f3f0fa] p-0 text-[#21183b] sm:p-4 lg:p-7">
      <div className="mx-auto flex min-h-screen w-full max-w-[1440px] overflow-hidden bg-white shadow-[0_24px_90px_rgba(36,20,73,.13)] sm:min-h-[calc(100vh-2rem)] sm:rounded-[30px] lg:min-h-[calc(100vh-3.5rem)] lg:rounded-[34px] lg:border lg:border-white">
        <section className="relative hidden w-1/2 overflow-hidden bg-gradient-to-br from-[#17102f] via-[#35216e] to-[#7654d8] text-white lg:flex lg:items-center lg:justify-center">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_24%_20%,rgba(197,176,255,.22),transparent_28%),radial-gradient(circle_at_82%_78%,rgba(217,255,85,.13),transparent_25%),linear-gradient(145deg,transparent,rgba(8,4,22,.28))]" />
          <div className="absolute -left-44 -bottom-48 h-[520px] w-[520px] rounded-full border border-white/10" />
          <div className="absolute -left-28 -bottom-32 h-[390px] w-[390px] rounded-full border border-white/10" />
          <div className="absolute -right-36 -top-32 h-[420px] w-[420px] rounded-full border border-white/10" />
          <div className="absolute right-14 top-16 h-40 w-40 rounded-full border border-[#d9ff55]/20" />
          <div className="absolute right-[6.8rem] top-[7.9rem] h-2.5 w-2.5 rounded-full bg-[#d9ff55] shadow-[0_0_24px_5px_rgba(217,255,85,.55)]" />
          <div className="absolute bottom-16 right-14 h-40 w-40 rounded-full bg-[#a88aff]/20 blur-3xl" />

          <div className="relative z-10 mx-auto max-w-xl px-12 text-center xl:px-16">
            <div className="mx-auto mb-9 flex h-24 w-24 items-center justify-center rounded-[30px] border border-white/70 bg-white shadow-[0_18px_60px_rgba(12,5,34,.28)]">
              <div className="flex h-[68px] w-[68px] items-center justify-center rounded-[23px] bg-gradient-to-br from-[#24164b] to-[#7352d0] text-[#e5d8ff]">
                <ShieldCheck size={35} strokeWidth={1.5} />
              </div>
            </div>
            <p className="mb-4 text-[10px] font-bold uppercase tracking-[.38em] text-[#d9ff55]">THE ART OF SCENT</p>
            <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-[-.035em] text-white xl:text-6xl">
              Your AFSANA <span className="block italic text-[#e3d7ff]">workspace.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-md text-sm leading-7 text-white/75 xl:text-base">
              One secure step before you begin. Set a password that is yours, then continue to your staff workspace.
            </p>
            <div className="mt-11 flex items-center justify-center gap-3" aria-hidden="true">
              <span className="h-1.5 w-7 rounded-full bg-white/35" />
              <span className="h-1.5 w-10 rounded-full bg-[#d9ff55]" />
              <span className="h-1.5 w-7 rounded-full bg-white/35" />
            </div>
            <div className="mx-auto mt-14 flex max-w-sm items-center justify-center gap-3 border-t border-white/15 pt-6 text-left">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-[#d9ff55]"><LockKeyhole size={16} /></div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.18em] text-white/90">Private staff access</p>
                <p className="mt-1 text-[11px] text-white/55">Your role and permissions stay protected.</p>
              </div>
              <Sparkles className="ml-auto shrink-0 text-white/40" size={18} />
            </div>
          </div>
          <span className="absolute bottom-7 left-9 text-[9px] font-semibold uppercase tracking-[.3em] text-white/35">AFSANA · PRIVATE WORKSPACE</span>
        </section>

        <section className="relative flex w-full flex-col justify-center bg-white px-6 py-10 sm:px-10 lg:w-1/2 lg:px-12 xl:px-20">
          <div className="absolute right-0 top-0 h-64 w-64 rounded-full bg-[#eee8ff]/60 blur-3xl" />
          <div className="relative mx-auto w-full max-w-md">
            <div className="mb-10 lg:hidden">
              <p className="font-display text-3xl font-semibold tracking-[.12em] text-[#2c1d50]">AFSANA</p>
              <p className="mt-1 text-[9px] font-semibold uppercase tracking-[.3em] text-[#8a70c9]">THE ART OF SCENT · STAFF PORTAL</p>
            </div>

            <div className="mb-9">
              <div className="mb-5 hidden h-1 w-12 rounded-full bg-gradient-to-r from-[#7451d1] to-[#d9ff55] lg:block" />
              <p className="mb-3 text-[10px] font-bold uppercase tracking-[.28em] text-[#8667ce]">AFSANA STAFF PORTAL · SECURITY</p>
              <h2 className="font-display text-4xl font-semibold leading-tight tracking-[-.035em] text-[#201735] sm:text-[42px]">Choose a new password.</h2>
              <p className="mt-3 text-sm leading-6 text-[#898196]">
                Your administrator set a temporary password. Create your own secure password to continue to your workspace.
              </p>
            </div>

            <div className="mb-6 flex items-start gap-3 rounded-2xl border border-[#e8e1f3] bg-[#fbfaff] p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eee8ff] text-[#7352d0]"><LockKeyhole size={19} /></div>
              <div>
                <p className="text-sm font-bold text-[#33234f]">A quick, secure setup</p>
                <p className="mt-1 text-xs leading-5 text-[#827992]">Use at least 10 characters and include both letters and numbers.</p>
              </div>
            </div>

            <ChangePasswordForm
              variant="portal"
              onSubmit={(current, next) => authApi.changePassword(current, next)}
              onDone={async () => { await refresh(); navigate("/admin", { replace: true }); }}
            />

            <div className="mt-8 border-t border-[#eeeaf5] pt-5 text-center">
              <button onClick={logout} className="text-xs font-semibold text-[#887f97] transition hover:text-[#4b357e] hover:underline">Sign out</button>
            </div>
            <p className="mt-7 flex items-center justify-center gap-2 text-[10px] font-medium uppercase tracking-[.16em] text-[#aaa3b5]">
              <ShieldCheck size={13} /> Secure AFSANA staff access <ArrowUpRight size={12} />
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
