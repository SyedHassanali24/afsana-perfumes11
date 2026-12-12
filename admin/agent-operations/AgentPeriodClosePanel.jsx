import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeOpsApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

const money = (value) => "PKR " + Number(value || 0).toLocaleString("en-PK");
const currentPeriod = () => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return year + "-" + month;
};
const previousPeriod = () => {
  const [year, month] = currentPeriod().split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
};
const periodLabel = (period) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period || "")) return period;
  const [year, month] = period.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PK", { month: "long", year: "numeric", timeZone: "Asia/Karachi" }).format(new Date(Date.UTC(year, month - 1, 15)));
};
const field = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#46336c] disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-ink hover:bg-bg disabled:opacity-50";
const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";

function Metric({ label, value, detail }) {
  return <div className="rounded-xl border border-border bg-bg/60 p-4"><p className="text-xs font-medium text-ink-muted">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums text-ink">{value}</p>{detail && <p className="mt-1 text-xs text-ink-muted">{detail}</p>}</div>;
}

export default function AgentPeriodClosePanel() {
  const { can } = useAuth();
  const canApprovePeriod = can("businessPeriods.approve");
  const [canCloseAll, setCanCloseAll] = useState(false);
  const canClose = canApprovePeriod && canCloseAll;
  const [period, setPeriod] = useState(previousPeriod);
  const [note, setNote] = useState("");
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [closedResult, setClosedResult] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await employeeOpsApi.closedPeriods();
      setRows(result.periods || []);
      setCanCloseAll(!!result.canCloseAll);
    } catch (e) {
      setError(e.message || "Monthly close history could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const closedSet = useMemo(() => new Set(rows.map((row) => row.period)), [rows]);
  const alreadyClosed = closedSet.has(period);
  const isCompletedMonth = period < currentPeriod();

  const closeSelectedPeriod = async (password) => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await employeeOpsApi.closePeriod(period, {
        note: note.trim() || undefined,
        confirmPassword: password,
      });
      setClosedResult(result);
      setNotice(periodLabel(period) + " has been closed successfully. Its summary is now locked.");
      setNote("");
      setConfirmOpen(false);
      await refresh();
    } catch (e) {
      setError(e.message || "This period could not be closed.");
      throw e;
    } finally {
      setSaving(false);
    }
  };

  const selected = rows.find((row) => row.period === period);
  const snapshot = closedResult?.period === period ? closedResult.snapshot : selected?.snapshot;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · BUSINESS CONTROLS</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Monthly period close</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">Close a completed agent-operations month after its commissions are settled. Closed months reject new backdated agent sales and franchise supplies.</p>
        </div>
        <button type="button" className={secondary} onClick={refresh} disabled={loading}><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")}/>Refresh</button>
      </header>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <section className={card + " space-y-4"}>
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#f1edfb] text-[#7157b5]"><CalendarCheck className="h-5 w-5"/></span>
          <div><h3 className="text-lg font-semibold text-ink">Close a completed month</h3><p className="mt-1 text-sm text-ink-muted">Pakistan Standard Time (Asia/Karachi) is used for monthly boundaries.</p></div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,240px)_minmax(0,1fr)]">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Month to close</span><input type="month" className={field} value={period} max={previousPeriod()} onChange={(e) => { setPeriod(e.target.value); setClosedResult(null); }}/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Closing note</span><input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional month-end note"/></label>
        </div>
        {alreadyClosed ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><div><p className="font-semibold text-emerald-800">{periodLabel(period)} is closed</p><p className="mt-1 text-xs text-emerald-700">A permanent period-close record already exists.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700"><LockKeyhole className="h-3.5 w-3.5"/>Closed</span></div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-4">
            <div><p className="font-semibold text-ink">{period ? periodLabel(period) : "Select a month"}</p><p className="mt-1 text-xs text-ink-muted">{!isCompletedMonth ? "The current or a future month cannot be closed." : "Pending commissions must be settled before closing."}</p></div>
            {canClose && <button type="button" className={primary} onClick={() => setConfirmOpen(true)} disabled={saving || !period || !isCompletedMonth}><ShieldCheck className="h-4 w-4"/>Close month</button>}
          </div>
        )}
      </section>

      {snapshot && <section className={card + " space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold text-ink">{periodLabel(period)} closing snapshot</h3><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Locked summary</span></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Agent direct sales" value={snapshot.directSalesCount} detail={money(snapshot.directSalesRevenue)}/>
          <Metric label="Franchise supplies" value={snapshot.franchiseSupplyCount} detail={money(snapshot.franchiseSupplyRevenue)}/>
          <Metric label="Total tracked revenue" value={money(snapshot.totalRevenue)} detail="Agent sales + franchise supplies"/>
          <Metric label="Commission entries" value={snapshot.commissionEntryCount} detail={snapshot.settledCommissionCount + " settled · " + money(snapshot.settledCommissionAmount)}/>
        </div>
      </section>}

      <section className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Closed month history</h3><p className="mt-1 text-sm text-ink-muted">A permanent record of the last 36 closed months.</p></div>
        {rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Period</th><th className="pr-3 text-right">Direct sales</th><th className="pr-3 text-right">Franchise supplies</th><th className="pr-3 text-right">Tracked revenue</th><th className="pr-3">Closed by</th><th className="text-right">Closed at</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-semibold text-ink">{periodLabel(row.period)}</td><td className="pr-3 text-right tabular-nums">{row.snapshot.directSalesCount}</td><td className="pr-3 text-right tabular-nums">{row.snapshot.franchiseSupplyCount}</td><td className="pr-3 text-right font-semibold tabular-nums">{money(row.snapshot.totalRevenue)}</td><td className="pr-3">{row.closedBy || "—"}</td><td className="text-right text-ink-muted">{row.closedAt ? new Date(row.closedAt).toLocaleDateString("en-PK") : "—"}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center"><p className="font-medium text-ink">No periods have been closed yet</p><p className="mt-1 text-sm text-ink-muted">Once a previous month is reconciled and commissions are settled, you can close it here.</p></div>}
      </section>

      <ConfirmPasswordModal
        open={confirmOpen}
        title={"Close " + periodLabel(period) + "?"}
        message="This is a permanent close for the agent-operations period. Pending commissions block closing. New backdated agent sales and franchise supplies for this month will be rejected."
        confirmLabel="Close month"
        onClose={() => setConfirmOpen(false)}
        onConfirm={closeSelectedPeriod}
      />
    </div>
  );
}
