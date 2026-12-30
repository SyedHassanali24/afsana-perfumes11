import { useCallback, useEffect, useState } from "react";
import { Check, X, RefreshCw, Package } from "lucide-react";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import { employeeOpsApi } from "../../src/services";

const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const date = (value) => value ? new Date(value).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" }) : "—";

export default function AgentStockRequestsPage() {
  const [rows, setRows] = useState([]);
  const [costs, setCosts] = useState({});
  const [note, setNote] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { const result = await employeeOpsApi.stockRequests({ status: "Pending", limit: 100 }); setRows(result.requests || []); }
    catch (err) { setError(err.message || "Stock requests could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const startReview = (row, decision) => {
    setNote("");
    setConfirm({ row, decision });
  };

  const submitReview = async (password) => {
    if (!confirm) return;
    const row = confirm.row;
    const lineCosts = (row.lines || []).filter((line) => costs[line.itemKey] !== undefined && costs[line.itemKey] !== "")
      .map((line) => ({ itemKey: line.itemKey, unitCost: Number(costs[line.itemKey]) }));
    setSaving(true); setError("");
    try {
      await employeeOpsApi.reviewStockRequest(row.id, {
        decision: confirm.decision, note: note.trim(), costs: lineCosts, confirmPassword: password,
      });
      setConfirm(null);
      setNotice(confirm.decision === "approve" ? "Stock approved and added to " + row.staffName + "'s inventory." : "Stock request rejected.");
      await refresh();
    } catch (err) { setError(err.message || "Stock request review failed."); }
    finally { setSaving(false); }
  };

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-700">AFSANA · Stock control</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">Staff Stock Requests</h1><p className="mt-1 text-sm text-slate-500">Approve extra items and assign their quantity to the right staff member.</p></div>
      <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700" onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4"/> Refresh</button>
    </header>
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    {loading ? <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Loading requests…</p> : rows.length ? <div className="space-y-3">
      {rows.map((row) => <article key={row.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Package className="h-5 w-5"/></span><div className="min-w-0 flex-1"><h2 className="font-semibold text-slate-900">{row.staffName}</h2><p className="text-xs text-slate-500">Requested {date(row.createdAt)}</p></div></div>
        {row.requestNote && <p className="mt-3 text-sm text-slate-600">{row.requestNote}</p>}
        <div className="mt-3 divide-y divide-slate-100">
          {(row.lines || []).map((line) => <div key={line.itemKey} className="grid gap-2 py-3 sm:grid-cols-[1fr_120px_220px] sm:items-center">
            <div><p className="text-sm font-medium text-slate-800">{line.name}</p><p className="text-xs capitalize text-slate-500">{line.kind} · Quantity {line.quantity}</p></div>
            <p className="text-sm text-slate-600">{line.sku || "—"}</p>
            <label className="text-xs font-medium text-slate-500">Unit cost (PKR), optional for catalogue items<input className={field + " mt-1"} type="number" min="0" step="0.01" value={costs[line.itemKey] ?? ""} onChange={(e) => setCosts((v) => ({ ...v, [line.itemKey]: e.target.value }))} placeholder={line.kind === "product" ? "Use catalogue cost" : "Required to approve"}/></label>
          </div>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
          <button className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white" onClick={() => startReview(row, "approve")}><Check className="h-4 w-4"/> Approve & issue stock</button>
          <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-semibold text-rose-700" onClick={() => startReview(row, "reject")}><X className="h-4 w-4"/> Reject</button>
        </div>
      </article>)}
    </div> : <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">There are no pending stock requests.</p>}
    {confirm && <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <label className="block text-xs font-medium text-slate-600">Admin note (optional)<input className={field + " mt-1.5"} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note for the staff member"/></label>
      <ConfirmPasswordModal open={!!confirm} title={confirm.decision === "approve" ? "Confirm stock issue" : "Confirm request rejection"} message={confirm.decision === "approve" ? "This will add the approved items to the staff member's stock." : "This will reject the staff stock request."} confirmLabel={confirm.decision === "approve" ? "Approve & issue" : "Reject request"} onClose={() => setConfirm(null)} onConfirm={submitReview}/>
    </div>}
  </div>;
}
