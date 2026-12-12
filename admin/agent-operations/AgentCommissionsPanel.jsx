import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeDollarSign, CheckCircle2, Clock3, Plus, RefreshCw, ShieldCheck } from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { agentCommissionsApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

const money = (value) => "PKR " + Number(value || 0).toLocaleString("en-PK");
const monthNow = () => {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
};
const field = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#46336c] disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-ink hover:bg-bg disabled:opacity-50";
const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";
const blankRule = { name: "Agent standard commission", staffId: "", basis: "revenue", ratePercent: "5", fixedPerSale: "0", minSaleAmount: "0" };

function Field({ label, children, hint }) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}</label>;
}
function Pill({ value }) {
  const style = value === "Settled" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800";
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-semibold " + style}>{value}</span>;
}

export default function AgentCommissionsPanel() {
  const { can, user } = useAuth();
  const canViewAll = can("agentCommissions.view");
  const canCreate = can("agentCommissions.create");
  const canEdit = can("agentCommissions.edit");
  const canSettle = can("agentCommissions.approve");
  const [period, setPeriod] = useState(monthNow);
  const [staffId, setStaffId] = useState(user?.staffId || "");
  const [method, setMethod] = useState("Cash");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [rule, setRule] = useState(blankRule);
  const [editingRuleId, setEditingRuleId] = useState("");
  const [rules, setRules] = useState([]);
  const [staff, setStaff] = useState([]);
  const [managerAccess, setManagerAccess] = useState(false);
  const [entries, setEntries] = useState([]);
  const [totals, setTotals] = useState({});
  const [settlements, setSettlements] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);
  const [showRuleForm, setShowRuleForm] = useState(false);
  const isGlobalManager = managerAccess;

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const ruleData = await agentCommissionsApi.rules();
      setRules(ruleData.rules || []);
      setStaff(ruleData.staff || []);
      setManagerAccess(!!ruleData.canManageAll);
      const nextStaff = staffId || user?.staffId || ruleData.staff?.[0]?.id || "";
      if (nextStaff && !staffId) setStaffId(nextStaff);
      const query = { period, ...(nextStaff ? { staffId: nextStaff } : {}), limit: 100 };
      const [ledger, payouts] = await Promise.all([
        agentCommissionsApi.ledger(query),
        agentCommissionsApi.settlements(query),
      ]);
      setEntries(ledger.entries || []);
      setTotals(ledger.totals || {});
      setSettlements(payouts.settlements || []);
    } catch (e) {
      setError(e.message || "Commission information could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [period, staffId, user?.staffId]);

  useEffect(() => { refresh(); }, [refresh]);

  const pendingAmount = Number(totals.Pending?.amount || 0);
  const pendingCount = Number(totals.Pending?.count || 0);
  const selectedStaffName = useMemo(() => staff.find((s) => String(s.id) === String(staffId))?.name || "Employee", [staff, staffId]);

  const askConfirm = (config) => setConfirm(config);
  const saveRule = (event) => {
    event.preventDefault();
    setError("");
    const payload = {
      name: rule.name.trim(),
      ...(rule.staffId ? { staffId: rule.staffId } : {}),
      basis: rule.basis,
      ratePercent: Number(rule.ratePercent),
      fixedPerSale: Number(rule.fixedPerSale),
      minSaleAmount: Number(rule.minSaleAmount),
    };
    askConfirm({
      title: editingRuleId ? "Update commission rule" : "Save commission rule",
      message: "The change applies to new agent sales only. Existing commission entries keep their original calculation.",
      confirmLabel: editingRuleId ? "Update rule" : "Save rule",
      action: async (password) => {
        setSaving(true);
        try {
          const body = { ...payload, confirmPassword: password };
          if (editingRuleId) await agentCommissionsApi.updateRule(editingRuleId, body);
          else await agentCommissionsApi.createRule(body);
          setRule(blankRule);
          setEditingRuleId("");
          setShowRuleForm(false);
          setNotice(editingRuleId ? "Commission rule updated." : "Commission rule saved for new sales.");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const toggleRule = (row) => askConfirm({
    title: row.isActive ? "Deactivate this rule?" : "Activate this rule?",
    message: row.isActive ? "New sales will use another active employee rule or the default rule." : "This becomes the active rule for its employee scope. Any other active rule in that scope will be deactivated.",
    confirmLabel: row.isActive ? "Deactivate" : "Activate",
    action: async (password) => {
      setSaving(true);
      try {
        await agentCommissionsApi.updateRule(row.id, { isActive: !row.isActive, confirmPassword: password });
        setNotice("Commission rule updated.");
        await refresh();
      } finally { setSaving(false); }
    },
  });

  const settleAll = () => {
    if (!staffId || pendingCount < 1) return;
    askConfirm({
      title: "Record commission payout",
      message: selectedStaffName + " will be marked paid for " + pendingCount + " commission entries totaling " + money(pendingAmount) + " for " + period + ". This action is permanent and audited.",
      confirmLabel: "Record payout",
      action: async (password) => {
        setSaving(true);
        try {
          const result = await agentCommissionsApi.settle({
            staffId, period, method, reference: reference.trim() || undefined,
            note: note.trim() || undefined, confirmPassword: password,
          });
          setNotice("Payout " + result.settlement?.settlementNumber + " recorded for " + money(result.settlement?.amount) + ".");
          setReference("");
          setNote("");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · EMPLOYEE REWARDS</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Commissions & payroll</h2>
          <p className="mt-1 text-sm text-ink-muted">Commission rules, earned amounts and recorded employee payouts.</p>
        </div>
        <button type="button" className={secondary} onClick={refresh} disabled={loading}><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")}/>Refresh</button>
      </header>
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className={card}><p className="text-sm text-ink-muted">Pending commission</p><p className="mt-2 text-2xl font-semibold text-ink">{money(pendingAmount)}</p><p className="mt-1 text-xs text-ink-muted">{pendingCount} sale entries · {period}</p></div>
        <div className={card}><p className="text-sm text-ink-muted">Already settled</p><p className="mt-2 text-2xl font-semibold text-ink">{money(totals.Settled?.amount)}</p><p className="mt-1 text-xs text-ink-muted">{Number(totals.Settled?.count || 0)} entries</p></div>
        <div className={card}><p className="text-sm text-ink-muted">Payout records</p><p className="mt-2 text-2xl font-semibold text-ink">{settlements.length}</p><p className="mt-1 text-xs text-ink-muted">Recorded disbursements in this period</p></div>
      </div>

      <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h3 className="text-lg font-semibold text-ink">Commission ledger</h3><p className="mt-1 text-sm text-ink-muted">Every entry is calculated from the saved sale and its rule snapshot.</p></div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Field label="Period"><input className={field} type="month" value={period} onChange={(e) => setPeriod(e.target.value)}/></Field>
            {isGlobalManager && <Field label="Employee"><select className={field} value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">All employees</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}{s.username ? " · " + s.username : ""}</option>)}</select></Field>}
          </div>
        </div>
        {entries.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Sale</th><th className="pr-3">Employee</th><th className="pr-3">Rule / basis</th><th className="pr-3 text-right">Base</th><th className="pr-3 text-right">Commission</th><th className="pr-3">Status</th><th className="text-right">Date</th></tr></thead><tbody>{entries.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-semibold text-ink">{row.saleNumber}</td><td className="pr-3">{row.staffName}</td><td className="pr-3"><span className="block">{row.ruleName}</span><span className="text-xs text-ink-muted">{row.basis} · {row.ratePercent}% + {money(row.fixedAmount)}</span></td><td className="pr-3 text-right tabular-nums">{money(row.baseAmount)}</td><td className="pr-3 text-right font-semibold tabular-nums">{money(row.amount)}</td><td className="pr-3"><Pill value={row.status}/></td><td className="text-right text-ink-muted">{row.saleAt ? new Date(row.saleAt).toLocaleDateString("en-PK") : "—"}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center"><p className="font-medium text-ink">No commission entries for this period</p><p className="mt-1 text-sm text-ink-muted">Once an active rule is set, new direct agent sales will appear here.</p></div>}
      </section>

      {canSettle && isGlobalManager && <section className={card + " space-y-4"}>
        <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f1edfb] text-[#7157b5]"><CheckCircle2 className="h-5 w-5"/></span><div><h3 className="text-lg font-semibold text-ink">Settle employee commission</h3><p className="text-sm text-ink-muted">Record a payout for the selected employee and month.</p></div></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {isGlobalManager && <Field label="Employee"><select className={field} value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Select employee</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
          <Field label="Payment method"><select className={field} value={method} onChange={(e) => setMethod(e.target.value)}><option>Cash</option><option>Bank Transfer</option><option>Other</option></select></Field>
          <Field label="Reference"><input className={field} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} placeholder="Receipt / transaction id"/></Field>
        </div>
        <Field label="Payout note"><input className={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Optional note"/></Field>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-4"><div><p className="text-sm font-semibold text-ink">{staffId ? selectedStaffName : "Select an employee"}</p><p className="text-xs text-ink-muted">{pendingCount} pending entries · {money(pendingAmount)} · {period}</p></div><button type="button" className={primary} disabled={saving || !staffId || pendingCount === 0} onClick={settleAll}><ShieldCheck className="h-4 w-4"/>Settle all pending</button></div>
      </section>}

      {canViewAll && <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold text-ink">Commission rules</h3><p className="mt-1 text-sm text-ink-muted">Staff-specific rules override the default rule. Existing entries never change when a rule is edited.</p></div>{canCreate && isGlobalManager && <button type="button" className={primary} onClick={() => { setEditingRuleId(""); setRule(blankRule); setShowRuleForm((v) => !v); }}><Plus className="h-4 w-4"/>New rule</button>}</div>
        {showRuleForm && canCreate && isGlobalManager && <form className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-bg/60 p-4 sm:grid-cols-2 lg:grid-cols-3" onSubmit={saveRule}>
          <Field label="Rule name"><input required minLength={2} maxLength={100} className={field} value={rule.name} onChange={(e) => setRule({ ...rule, name: e.target.value })}/></Field>
          <Field label="Applies to"><select className={field} value={rule.staffId} onChange={(e) => setRule({ ...rule, staffId: e.target.value })}><option value="">All employees (default)</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          <Field label="Commission basis"><select className={field} value={rule.basis} onChange={(e) => setRule({ ...rule, basis: e.target.value })}><option value="revenue">Sales revenue</option><option value="profit">Gross profit</option></select></Field>
          <Field label="Percentage (%)"><input required type="number" min="0" max="100" step="0.01" className={field} value={rule.ratePercent} onChange={(e) => setRule({ ...rule, ratePercent: e.target.value })}/></Field>
          <Field label="Fixed incentive per sale (PKR)"><input type="number" min="0" className={field} value={rule.fixedPerSale} onChange={(e) => setRule({ ...rule, fixedPerSale: e.target.value })}/></Field>
          <Field label="Minimum sale amount (PKR)"><input type="number" min="0" className={field} value={rule.minSaleAmount} onChange={(e) => setRule({ ...rule, minSaleAmount: e.target.value })}/></Field>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-3"><button className={primary} type="submit" disabled={saving}>{editingRuleId ? "Update rule" : "Save rule"}</button><button className={secondary} type="button" onClick={() => { setShowRuleForm(false); setEditingRuleId(""); setRule(blankRule); }}>Cancel</button></div>
        </form>}
        {rules.length ? <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Rule</th><th className="pr-3">Employee scope</th><th className="pr-3">Basis</th><th className="pr-3 text-right">Rate</th><th className="pr-3 text-right">Fixed</th><th className="pr-3">Status</th><th className="text-right">Action</th></tr></thead><tbody>{rules.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-semibold">{row.name}</td><td className="pr-3">{row.staffName}</td><td className="pr-3 capitalize">{row.basis}</td><td className="pr-3 text-right">{row.ratePercent}%</td><td className="pr-3 text-right">{money(row.fixedPerSale)}</td><td className="pr-3"><Pill value={row.isActive ? "Active" : "Inactive"}/></td><td className="text-right"><div className="flex justify-end gap-2">{canEdit && isGlobalManager && <><button type="button" className={secondary + " py-2"} disabled={saving} onClick={() => { setEditingRuleId(row.id); setRule({ name: row.name, staffId: row.staffId || "", basis: row.basis, ratePercent: String(row.ratePercent), fixedPerSale: String(row.fixedPerSale), minSaleAmount: String(row.minSaleAmount) }); setShowRuleForm(true); }}>Edit</button><button type="button" className={secondary + " py-2"} disabled={saving} onClick={() => toggleRule(row)}>{row.isActive ? "Deactivate" : "Activate"}</button></>}</div></td></tr>)}</tbody></table></div> : <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No commission rules have been created yet.</p>}
      </section>}

      {settlements.length > 0 && <section className={card + " space-y-3"}><h3 className="text-lg font-semibold text-ink">Payout history</h3><div className="space-y-2">{settlements.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3"><div><p className="font-semibold text-ink">{row.settlementNumber} · {row.staffName}</p><p className="text-xs text-ink-muted">{row.period} · {row.entryCount} entries · {row.method}{row.reference ? " · " + row.reference : ""}</p></div><div className="text-right"><p className="font-semibold text-ink">{money(row.amount)}</p><p className="text-xs text-ink-muted">{row.settledAt ? new Date(row.settledAt).toLocaleDateString("en-PK") : "—"}</p></div></div>)}</div></section>}

      <ConfirmPasswordModal
        open={Boolean(confirm)}
        title={confirm?.title || "Confirm action"}
        message={confirm?.message || ""}
        confirmLabel={confirm?.confirmLabel || "Confirm"}
        onClose={() => setConfirm(null)}
        onConfirm={async (password) => {
          try {
            await confirm?.action?.(password);
            setConfirm(null);
          } catch (e) {
            setError(e.message || "The commission action could not be completed.");
          }
        }}
      />
    </div>
  );
}
