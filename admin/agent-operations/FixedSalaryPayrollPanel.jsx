import { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Banknote, CalendarClock, CircleDollarSign, Plus, Printer, RefreshCw, ShieldCheck, Wallet } from "lucide-react";
import { openEmployeePayslip } from "./employeePayslip";
import { useAuth } from "../../src/auth/AuthContext";
import { employeePayrollApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

const money = (value) => "PKR " + Number(value || 0).toLocaleString("en-PK", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const periodNow = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return parts.find((part) => part.type === "year").value + "-" + parts.find((part) => part.type === "month").value;
};
const monthLabel = (period) => {
  const [year, month] = period.split("-").map(Number);
  return new Intl.DateTimeFormat("en-PK", { month: "long", year: "numeric", timeZone: "Asia/Karachi" }).format(new Date(Date.UTC(year, month - 1, 15)));
};
const dateLabel = (value) => value ? new Date(value).toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const input = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#46336c] disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-ink hover:bg-bg disabled:opacity-50";
const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";
const blankSalary = { staffId: "", effectiveMonth: periodNow(), monthlySalary: "", monthlyAllowance: "0", note: "" };

function Field({ label, children, hint }) {
  return <label className="block min-w-0"><span className="mb-1.5 block text-sm font-medium text-ink">{label}</span>{children}{hint && <span className="mt-1 block text-xs text-ink-muted">{hint}</span>}</label>;
}
function Status({ value }) {
  const tone = value === "Paid" || value === "Approved"
    ? "bg-emerald-50 text-emerald-700"
    : value === "Draft"
      ? "bg-slate-100 text-slate-700"
      : "bg-amber-50 text-amber-800";
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-semibold " + tone}>{value}</span>;
}
function Metric({ label, value, detail, icon: Icon }) {
  return <div className={card}><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-ink-muted">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>{detail && <p className="mt-1 text-xs text-ink-muted">{detail}</p>}</div><span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f1edfb] text-[#7157b5]"><Icon className="h-5 w-5"/></span></div></div>;
}

export default function FixedSalaryPayrollPanel() {
  const { can } = useAuth();
  const canView = can("employeePayroll.view");
  const canCreate = can("employeePayroll.create");
  const canEdit = can("employeePayroll.edit");
  const canApprovePermission = can("employeePayroll.approve");
  const [period, setPeriod] = useState(periodNow);
  const [overview, setOverview] = useState({ rules: [], staff: [], runs: [], canManage: false, canApprove: false });
  const [payments, setPayments] = useState([]);
  const [salary, setSalary] = useState(blankSalary);
  const [adjustment, setAdjustment] = useState(null);
  const [payment, setPayment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [nextOverview, nextPayments] = await Promise.all([
        employeePayrollApi.overview(),
        employeePayrollApi.payments(period),
      ]);
      setOverview(nextOverview);
      setPayments(nextPayments.payments || []);
      setSalary((old) => old.staffId || !nextOverview.staff?.length
        ? old
        : { ...old, staffId: nextOverview.staff[0].id });
    } catch (e) {
      setError(e.message || "Payroll information could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => { refresh(); }, [refresh]);

  const run = useMemo(() => overview.runs.find((row) => row.period === period) || null, [overview.runs, period]);
  const totalBalance = run ? Math.max(0, Number(run.netTotal || 0) - Number(run.paidTotal || 0)) : 0;
  const managerAccess = !!overview.canManage;
  const approveAccess = canApprovePermission && !!overview.canApprove;
  const activePaymentItems = run?.items?.filter((item) => Number(item.balance) > 0) || [];

  const ask = (config) => setConfirm(config);
  const createSalaryRule = (event) => {
    event.preventDefault();
    setError("");
    const payload = {
      staffId: salary.staffId,
      effectiveMonth: salary.effectiveMonth,
      monthlySalary: Number(salary.monthlySalary),
      monthlyAllowance: Number(salary.monthlyAllowance || 0),
      note: salary.note.trim() || undefined,
    };
    const employee = overview.staff.find((row) => String(row.id) === String(salary.staffId));
    ask({
      title: "Save fixed salary terms",
      message: (employee?.name || "Employee") + " will receive " + money(payload.monthlySalary) +
        " monthly salary plus " + money(payload.monthlyAllowance) + " allowance from " + payload.effectiveMonth +
        ". Existing payroll runs remain unchanged.",
      confirmLabel: "Save salary terms",
      action: async (password) => {
        setSaving(true);
        try {
          await employeePayrollApi.createSalaryRule({ ...payload, confirmPassword: password });
          setSalary({ ...blankSalary, staffId: salary.staffId, effectiveMonth: salary.effectiveMonth });
          setNotice("Fixed salary terms saved. The effective month is " + payload.effectiveMonth + ".");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const generateRun = () => ask({
    title: "Generate " + monthLabel(period) + " payroll?",
    message: "A draft payroll snapshot will be created from the salary terms effective in this month. It will not issue money until it is approved and payments are recorded.",
    confirmLabel: "Generate draft",
    action: async (password) => {
      setSaving(true);
      try {
        await employeePayrollApi.generateRun(period, { note: "Monthly fixed salary payroll", confirmPassword: password });
        setNotice("Draft payroll generated for " + monthLabel(period) + ".");
        await refresh();
      } finally { setSaving(false); }
    },
  });

  const approveRun = () => ask({
    title: "Approve " + monthLabel(period) + " payroll?",
    message: "This locks all salary and adjustment amounts for " + run.employeeCount + " employees. Approved amounts cannot be edited; use payment entries to record actual disbursements.",
    confirmLabel: "Approve payroll",
    action: async (password) => {
      setSaving(true);
      try {
        await employeePayrollApi.approveRun(period, { note: "Approved fixed salary payroll", confirmPassword: password });
        setNotice("Payroll approved. Employee payments can now be recorded.");
        await refresh();
      } finally { setSaving(false); }
    },
  });

  const saveAdjustment = (event) => {
    event.preventDefault();
    if (!adjustment || !run) return;
    const payload = {
      additions: Number(adjustment.additions || 0),
      deductions: Number(adjustment.deductions || 0),
      note: adjustment.note.trim() || "",
    };
    ask({
      title: "Save payroll adjustment",
      message: "Update " + adjustment.staffName + " by additions " + money(payload.additions) +
        " and deductions " + money(payload.deductions) + ". This is saved in the draft payroll and recorded in the audit log.",
      confirmLabel: "Save adjustment",
      action: async (password) => {
        setSaving(true);
        try {
          await employeePayrollApi.updateAdjustment(period, adjustment.staffId, { ...payload, confirmPassword: password });
          setAdjustment(null);
          setNotice("Payroll adjustment saved.");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const recordPayment = (event) => {
    event.preventDefault();
    if (!payment || !run) return;
    const payload = {
      staffId: payment.staffId,
      amount: Number(payment.amount),
      method: payment.method,
      reference: payment.reference.trim() || undefined,
      note: payment.note.trim() || undefined,
    };
    ask({
      title: "Record salary payment",
      message: money(payload.amount) + " will be recorded for " + payment.staffName + " for " + period + ". This records a disbursement; it does not initiate a bank transfer.",
      confirmLabel: "Record payment",
      action: async (password) => {
        setSaving(true);
        try {
          const result = await employeePayrollApi.recordPayment(period, { ...payload, confirmPassword: password });
          setPayment(null);
          setNotice("Payment " + result.payment?.paymentNumber + " recorded for " + payment.staffName + ".");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · FINANCE & PEOPLE</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Fixed salary payroll</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">Monthly employee salary, allowances, reviewed adjustments and recorded payments. This is separate from sales commission.</p>
        </div>
        <button type="button" className={secondary} onClick={refresh} disabled={loading}><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")}/>Refresh</button>
      </header>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><h3 className="text-lg font-semibold text-ink">Payroll period</h3><p className="mt-1 text-sm text-ink-muted">Month boundaries use Pakistan Standard Time.</p></div>
          <Field label="Select month"><input type="month" className={input} value={period} max={periodNow()} onChange={(e) => { setPeriod(e.target.value); setAdjustment(null); setPayment(null); }}/></Field>
        </div>
        {run ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-bg p-4">
            <div><div className="flex flex-wrap items-center gap-2"><p className="font-semibold text-ink">{monthLabel(period)} payroll</p><Status value={run.status}/></div><p className="mt-1 text-xs text-ink-muted">{run.employeeCount} employees · created {dateLabel(run.createdAt)}</p></div>
            {run.status === "Draft" && approveAccess && <button type="button" className={primary} onClick={approveRun} disabled={saving}><BadgeCheck className="h-4 w-4"/>Approve payroll</button>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border p-4">
            <div><p className="font-semibold text-ink">No payroll run for {monthLabel(period)}</p><p className="mt-1 text-xs text-ink-muted">Generate one after employee salary terms have been set.</p></div>
            {canCreate && managerAccess && <button type="button" className={primary} onClick={generateRun} disabled={saving}><CalendarClock className="h-4 w-4"/>Generate draft payroll</button>}
          </div>
        )}
      </section>

      {run && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={Wallet} label="Gross payroll" value={money(run.grossTotal)} detail={run.employeeCount + " employee records"}/>
        <Metric icon={CircleDollarSign} label="Total deductions" value={money(run.deductionTotal)} detail="Adjustments saved in draft"/>
        <Metric icon={BadgeCheck} label="Net payroll" value={money(run.netTotal)} detail="Approved salary payable"/>
        <Metric icon={Banknote} label="Remaining balance" value={money(totalBalance)} detail={money(run.paidTotal) + " paid to date"}/>
      </div>}

      {run && <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold text-ink">Employee payslips</h3><p className="mt-1 text-sm text-ink-muted">Salary values are snapshots for this period. Approved unpaid leave is deducted from fixed salary using calendar days in this month; allowances are not reduced.</p></div><Status value={run.status}/></div>
        {run.items?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3 text-right">Fixed salary</th><th className="pr-3 text-right">Allowance</th><th className="pr-3 text-right">Additions</th><th className="pr-3 text-right">Unpaid leave</th><th className="pr-3 text-right">Other deductions</th><th className="pr-3 text-right">Total deductions</th><th className="pr-3 text-right">Gross</th><th className="pr-3 text-right">Net pay</th><th className="pr-3 text-right">Paid</th><th className="pr-3">Payment</th><th className="text-right">Action</th></tr></thead><tbody>{run.items.map((item) => <tr key={item.staffId} className="border-b border-border/70"><td className="py-3 pr-3"><p className="font-semibold text-ink">{item.staffName}</p><p className="text-xs text-ink-muted">{item.jobTitle || "Employee"}</p>{item.adjustmentNote && <p className="mt-1 max-w-[180px] text-[11px] text-ink-muted">{item.adjustmentNote}</p>}</td><td className="pr-3 text-right tabular-nums">{money(item.monthlySalary)}</td><td className="pr-3 text-right tabular-nums">{money(item.monthlyAllowance)}</td><td className="pr-3 text-right tabular-nums">{money(item.additions)}</td><td className="pr-3 text-right tabular-nums"><span>{item.unpaidLeaveDays || 0} days</span><p className="text-[11px] text-ink-muted">{money(item.unpaidLeaveDeduction)}</p></td><td className="pr-3 text-right tabular-nums">{money(item.otherDeductions ?? Math.max(0, Number(item.deductions || 0) - Number(item.unpaidLeaveDeduction || 0)))}</td><td className="pr-3 text-right font-medium tabular-nums">{money(item.deductions)}</td><td className="pr-3 text-right tabular-nums">{money(item.gross)}</td><td className="pr-3 text-right font-semibold tabular-nums">{money(item.netPay)}</td><td className="pr-3 text-right tabular-nums">{money(item.paidAmount)}</td><td className="pr-3"><Status value={item.paymentStatus}/><p className="mt-1 text-[11px] text-ink-muted">Balance {money(item.balance)}</p></td><td className="text-right"><div className="flex justify-end gap-2">{run.status === "Draft" && canEdit && managerAccess && <button type="button" className={secondary + " px-3 py-2"} disabled={saving} onClick={() => setAdjustment({ staffId: item.staffId, staffName: item.staffName, additions: String(item.additions || 0), deductions: String(item.otherDeductions ?? Math.max(0, Number(item.deductions || 0) - Number(item.unpaidLeaveDeduction || 0))), note: item.adjustmentNote || "" })}>Adjust</button>}{["Approved", "Partially Paid"].includes(run.status) && approveAccess && Number(item.balance) > 0 && <button type="button" className={primary + " px-3 py-2"} disabled={saving} onClick={() => setPayment({ staffId: item.staffId, staffName: item.staffName, amount: String(item.balance), method: "Bank Transfer", reference: "", note: "" })}>Pay</button>}<button type="button" className={secondary + " px-3 py-2"} onClick={() => { const employeePayments = payments.filter((row) => String(row.staffId) === String(item.staffId)); if (!openEmployeePayslip(item, period, run.status, employeePayments)) setError("Allow pop-ups for this site to print the salary slip."); }}><Printer className="h-4 w-4"/>Print slip</button></div></td></tr>)}</tbody></table></div> : <p className="text-sm text-ink-muted">No employee salary records in this payroll.</p>}
      </section>}

      {adjustment && run?.status === "Draft" && <form onSubmit={saveAdjustment} className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Adjust salary · {adjustment.staffName}</h3><p className="mt-1 text-sm text-ink-muted">Use additions for overtime/bonus and deductions for unpaid leave or other agreed deductions.</p></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Additional earnings (PKR)"><input className={input} type="number" min="0" step="0.01" value={adjustment.additions} onChange={(e) => setAdjustment((old) => ({ ...old, additions: e.target.value }))}/></Field><Field label="Other deductions (PKR)" hint="Approved unpaid leave is calculated separately and included in total deductions."><input className={input} type="number" min="0" step="0.01" value={adjustment.deductions} onChange={(e) => setAdjustment((old) => ({ ...old, deductions: e.target.value }))}/></Field><div className="sm:col-span-2"><Field label="Adjustment reason"><input className={input} maxLength={500} value={adjustment.note} onChange={(e) => setAdjustment((old) => ({ ...old, note: e.target.value }))} placeholder="Bonus, overtime, unpaid leave, advance recovery…"/></Field></div></div>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondary} onClick={() => setAdjustment(null)}>Cancel</button><button type="submit" className={primary} disabled={saving}>Save adjustment</button></div>
      </form>}

      {payment && run && <form onSubmit={recordPayment} className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Record payment · {payment.staffName}</h3><p className="mt-1 text-sm text-ink-muted">Remaining salary balance: {money(run.items.find((item) => String(item.staffId) === String(payment.staffId))?.balance || 0)}. This records payment evidence; no bank transaction is initiated.</p></div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Payment amount (PKR)"><input required className={input} type="number" min="0.01" step="0.01" value={payment.amount} onChange={(e) => setPayment((old) => ({ ...old, amount: e.target.value }))}/></Field><Field label="Payment method"><select className={input} value={payment.method} onChange={(e) => setPayment((old) => ({ ...old, method: e.target.value }))}><option>Bank Transfer</option><option>Cash</option><option>Other</option></select></Field><Field label="Reference / transaction ID"><input className={input} maxLength={100} value={payment.reference} onChange={(e) => setPayment((old) => ({ ...old, reference: e.target.value }))}/></Field><Field label="Note"><input className={input} maxLength={500} value={payment.note} onChange={(e) => setPayment((old) => ({ ...old, note: e.target.value }))}/></Field></div>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" className={secondary} onClick={() => setPayment(null)}>Cancel</button><button type="submit" className={primary} disabled={saving}>Record salary payment</button></div>
      </form>}

      <section className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Employee salary terms</h3><p className="mt-1 text-sm text-ink-muted">A new salary amount takes effect from the selected month. Previous terms remain in the history.</p></div>
        {canCreate && managerAccess && <form onSubmit={createSalaryRule} className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-bg/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Employee"><select required className={input} value={salary.staffId} onChange={(e) => setSalary((old) => ({ ...old, staffId: e.target.value }))}><option value="">Select employee</option>{overview.staff.map((row) => <option key={row.id} value={row.id}>{row.name}{row.jobTitle ? " · " + row.jobTitle : ""}</option>)}</select></Field>
          <Field label="Effective month"><input required type="month" className={input} value={salary.effectiveMonth} onChange={(e) => setSalary((old) => ({ ...old, effectiveMonth: e.target.value }))}/></Field>
          <Field label="Monthly fixed salary (PKR)"><input required type="number" min="1" step="0.01" className={input} value={salary.monthlySalary} onChange={(e) => setSalary((old) => ({ ...old, monthlySalary: e.target.value }))}/></Field>
          <Field label="Monthly allowance (PKR)"><input type="number" min="0" step="0.01" className={input} value={salary.monthlyAllowance} onChange={(e) => setSalary((old) => ({ ...old, monthlyAllowance: e.target.value }))}/></Field>
          <div className="sm:col-span-2"><Field label="Salary note"><input className={input} maxLength={500} value={salary.note} onChange={(e) => setSalary((old) => ({ ...old, note: e.target.value }))} placeholder="Offer letter / agreed salary terms"/></Field></div>
          <div className="flex items-end"><button type="submit" className={primary} disabled={saving || !salary.staffId}><Plus className="h-4 w-4"/>Save salary terms</button></div>
        </form>}
        {overview.rules?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3">Effective from</th><th className="pr-3 text-right">Fixed salary</th><th className="pr-3 text-right">Allowance</th><th className="pr-3">Ends</th><th>Terms note</th></tr></thead><tbody>{overview.rules.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3"><p className="font-semibold text-ink">{row.staffName}</p><p className="text-xs text-ink-muted">{row.jobTitle || row.username || "Employee"}</p></td><td className="pr-3">{row.effectiveMonth}</td><td className="pr-3 text-right tabular-nums">{money(row.monthlySalary)}</td><td className="pr-3 text-right tabular-nums">{money(row.monthlyAllowance)}</td><td className="pr-3 text-ink-muted">{row.effectiveTo ? dateLabel(row.effectiveTo) : "Current"}</td><td className="text-xs text-ink-muted">{row.note || "—"}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center"><p className="font-medium text-ink">No fixed salary terms yet</p><p className="mt-1 text-sm text-ink-muted">Add salary terms for employees before generating a monthly payroll.</p></div>}
      </section>

      <section className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Payroll payment history</h3><p className="mt-1 text-sm text-ink-muted">Every cash or bank payment is recorded separately, including partial installments.</p></div>
        {payments.length ? <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Payment</th><th className="pr-3">Employee</th><th className="pr-3">Date / period</th><th className="pr-3">Method</th><th className="pr-3">Reference</th><th className="text-right">Amount</th></tr></thead><tbody>{payments.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-semibold text-ink">{row.paymentNumber}</td><td className="pr-3">{row.staffName}</td><td className="pr-3 text-ink-muted">{dateLabel(row.paidAt)} · {row.period}</td><td className="pr-3">{row.method}</td><td className="pr-3 text-ink-muted">{row.reference || "—"}</td><td className="text-right font-semibold tabular-nums">{money(row.amount)}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-7 text-center text-sm text-ink-muted">No salary payments are recorded for this month.</div>}
      </section>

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
            setError(e.message || "The payroll action could not be completed.");
          }
        }}
      />
    </div>
  );
}
