import { useCallback, useEffect, useState } from "react";
import { Check, X, RefreshCw, ExternalLink } from "lucide-react";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import { growthApi } from "../../src/services";

const money = (value) => "PKR " + Number(value || 0).toLocaleString("en-PK");
const date = (value) => value ? new Date(value).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }) : "—";
const badge = (status) => status === "Approved" ? "bg-emerald-50 text-emerald-700" : status === "Rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800";

export default function InfluencerRequestsPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [reviewNote, setReviewNote] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = await growthApi.requests(); setRows(result.requests || []); }
    catch (err) { setError(err.message || "Influencer requests could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const review = (row, decision) => {
    setReviewNote("");
    setConfirm({
      row, decision,
      title: decision === "approve" ? "Approve influencer code" : "Reject influencer request",
      message: decision === "approve"
        ? "This creates and activates the influencer's referral code. Confirm the discount and commission terms before continuing."
        : "The request will be marked as rejected. No referral code will be activated.",
      confirmLabel: decision === "approve" ? "Approve & activate" : "Reject request",
    });
  };

  const submitReview = async (password) => {
    if (!confirm) return;
    await growthApi.reviewRequest(confirm.row.id, {
      decision: confirm.decision, note: reviewNote.trim(), confirmPassword: password,
    });
    setNotice(confirm.decision === "approve" ? confirm.row.code + " approved and activated." : confirm.row.code + " request rejected.");
    setConfirm(null);
    await refresh();
  };

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-700">AFSANA · Growth operations</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">Influencer Requests</h1><p className="mt-1 text-sm text-slate-500">Review staff-submitted influencer partnerships before any code becomes active.</p></div>
      <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700" onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4"/> Refresh</button>
    </header>
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    {loading ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading requests…</p> : rows.length ? <div className="space-y-3">
      {rows.map((row) => <article key={row.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold text-slate-900">{row.influencerName}</h2><span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + badge(row.status)}>{row.status}</span></div>
            <p className="mt-1 text-sm text-slate-500">Requested by {row.staffName} · {date(row.createdAt)}</p>
            <p className="mt-3 text-sm font-semibold text-slate-900">Code: {row.code}</p>
            <p className="mt-1 text-xs text-slate-500">{row.platform} · {row.handle || "No username provided"}</p>
            <a className="mt-2 inline-flex items-center gap-1 break-all text-sm font-medium text-amber-800 underline" href={row.profileUrl} target="_blank" rel="noreferrer">Open influencer profile <ExternalLink className="h-3.5 w-3.5"/></a>
          </div>
          <div className="shrink-0 text-sm sm:text-right">
            <p className="text-slate-700">Customer discount: <strong>{row.discountValue}{row.discountType === "percentage" ? "%" : row.discountType === "fixed" ? " PKR" : ""}</strong></p>
            <p className="mt-1 text-slate-700">Commission: <strong>{row.commissionValue}{row.commissionType === "percentage" ? "%" : " PKR"}</strong></p>
          </div>
        </div>
        {row.note && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{row.note}</p>}
        {row.reviewNote && <p className="mt-3 text-sm text-slate-500">Admin note: {row.reviewNote}</p>}
        {row.status === "Pending" && <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <button className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" onClick={() => review(row, "approve")}><Check className="h-4 w-4"/> Approve & activate</button>
          <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700" onClick={() => review(row, "reject")}><X className="h-4 w-4"/> Reject</button>
        </div>}
      </article>)}
    </div> : <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No influencer requests yet.</p>}
    {confirm && <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <label className="block text-xs font-medium text-slate-600">Admin review note (optional)<input className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Add a note for the staff member"/></label>
      <ConfirmPasswordModal open={!!confirm} title={confirm.title} message={confirm.message} confirmLabel={confirm.confirmLabel} onClose={() => setConfirm(null)} onConfirm={submitReview}/>
    </div>}
  </div>;
}
