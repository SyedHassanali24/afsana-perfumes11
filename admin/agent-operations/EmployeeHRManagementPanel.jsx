import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Clock3, Plus, RefreshCw, Save, ShieldCheck } from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeAttendanceApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";
const input = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#46336c] disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-sm font-semibold text-ink hover:bg-bg disabled:opacity-50";
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const todayKey = () => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return p.find(x => x.type === "year").value + "-" + p.find(x => x.type === "month").value + "-" + p.find(x => x.type === "day").value;
};
const yearNow = () => Number(todayKey().slice(0, 4));
const blankBalance = (year) => ({ staffId: "", year, leaveType: "Annual", entitlementDays: "", adjustmentDays: "0", note: "" });
const blankHoliday = (year) => ({ date: year + "-01-01", name: "", kind: "Public", note: "" });
const blankShift = () => ({ name: "", daysOfWeek: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "18:00", breakMinutes: "60", graceMinutes: "10" });
const blankAssignment = (date) => ({ staffId: "", shiftId: "", effectiveFrom: date, effectiveTo: "", note: "" });
const dateLabel = (value) => value ? new Date(value + "T12:00:00+05:00").toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";

export default function EmployeeHRManagementPanel({ period }) {
  const { can } = useAuth();
  const permissions = {
    balancesView: can("leaveBalances.view"),
    balancesEdit: can("leaveBalances.edit"),
    calendarView: can("workCalendar.view"),
    calendarCreate: can("workCalendar.create"),
    calendarEdit: can("workCalendar.edit"),
    shiftsView: can("shiftSchedules.view"),
    shiftsCreate: can("shiftSchedules.create"),
    shiftsEdit: can("shiftSchedules.edit"),
  };
  const year = Number(period?.slice(0, 4) || yearNow());
  const [balanceData, setBalanceData] = useState({ balances: [], employees: [], canManage: false });
  const [holidayData, setHolidayData] = useState({ holidays: [], canCreate: false, canEdit: false });
  const [shiftData, setShiftData] = useState({ shifts: [], assignments: [], employees: [], canManage: false });
  const [balanceForm, setBalanceForm] = useState(blankBalance(year));
  const [holidayForm, setHolidayForm] = useState(blankHoliday(year));
  const [shiftForm, setShiftForm] = useState(blankShift());
  const [assignmentForm, setAssignmentForm] = useState(blankAssignment(todayKey()));
  const [endAssignment, setEndAssignment] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    const jobs = [];
    if (permissions.balancesView) jobs.push(employeeAttendanceApi.balances({ year }).then(setBalanceData));
    if (permissions.calendarView) jobs.push(employeeAttendanceApi.holidays({ year, includeInactive: "true" }).then(setHolidayData));
    if (permissions.shiftsView) jobs.push(employeeAttendanceApi.shifts({ period }).then(setShiftData));
    const results = await Promise.allSettled(jobs);
    const failed = results.find((item) => item.status === "rejected");
    if (failed) setError(failed.reason?.message || "HR information could not be loaded.");
    setLoading(false);
  }, [year, period, permissions.balancesView, permissions.calendarView, permissions.shiftsView]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    setBalanceForm((old) => ({ ...old, year }));
    setHolidayForm((old) => ({ ...old, date: year + old.date.slice(4) }));
  }, [year]);

  const employees = useMemo(() => {
    const rows = balanceData.employees?.length ? balanceData.employees : shiftData.employees || [];
    return rows;
  }, [balanceData.employees, shiftData.employees]);

  const ask = (title, message, confirmLabel, action) => setConfirm({ title, message, confirmLabel, action });
  const submitBalance = (event) => {
    event.preventDefault();
    const payload = {
      staffId: balanceForm.staffId, year, leaveType: balanceForm.leaveType,
      entitlementDays: Number(balanceForm.entitlementDays),
      adjustmentDays: Number(balanceForm.adjustmentDays || 0),
      note: balanceForm.note.trim() || undefined,
    };
    const employee = employees.find((row) => String(row.id) === String(payload.staffId));
    ask("Save yearly leave entitlement", (employee?.name || "Employee") + " · " + payload.leaveType + " · " + payload.entitlementDays + " entitlement days and " + payload.adjustmentDays + " adjustment days for " + year + ". Existing approved leave cannot be overdrawn.", "Save leave balance", async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.saveBalance({ ...payload, confirmPassword: password });
        setNotice("Yearly leave balance saved.");
        setBalanceForm((old) => ({ ...old, note: "" }));
        await refresh();
      } finally { setSaving(false); }
    });
  };
  const editBalance = (row) => setBalanceForm({
    staffId: row.staffId, year, leaveType: row.leaveType,
    entitlementDays: String(row.entitlementDays), adjustmentDays: String(row.adjustmentDays),
    note: row.note || "",
  });

  const submitHoliday = (event) => {
    event.preventDefault();
    const payload = { ...holidayForm, name: holidayForm.name.trim(), note: holidayForm.note.trim() || undefined };
    ask("Add holiday to work calendar", payload.name + " · " + payload.date + " · " + payload.kind + ".", "Add holiday", async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.createHoliday({ ...payload, confirmPassword: password });
        setNotice("Holiday added to the calendar.");
        setHolidayForm(blankHoliday(year));
        await refresh();
      } finally { setSaving(false); }
    });
  };
  const toggleHoliday = (row) => ask(
    row.isActive ? "Archive calendar day?" : "Restore calendar day?",
    row.name + " · " + row.date,
    row.isActive ? "Archive holiday" : "Restore holiday",
    async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.updateHoliday(row.id, { isActive: !row.isActive, confirmPassword: password });
        setNotice(row.isActive ? "Holiday archived." : "Holiday restored.");
        await refresh();
      } finally { setSaving(false); }
    },
  );

  const submitShift = (event) => {
    event.preventDefault();
    if (!shiftForm.daysOfWeek.length) { setError("Select at least one working day."); return; }
    const payload = {
      ...shiftForm, breakMinutes: Number(shiftForm.breakMinutes),
      graceMinutes: Number(shiftForm.graceMinutes),
    };
    ask("Create shift template", payload.name + " · " + payload.startTime + "–" + payload.endTime + " · " + payload.daysOfWeek.map(day => dayNames[day]).join(", ") + " (Pakistan time).", "Create shift", async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.createShift({ ...payload, confirmPassword: password });
        setNotice("Shift template created.");
        setShiftForm(blankShift());
        await refresh();
      } finally { setSaving(false); }
    });
  };
  const submitAssignment = (event) => {
    event.preventDefault();
    const selectedShift = shiftData.shifts.find((row) => String(row.id) === String(assignmentForm.shiftId));
    const selectedEmployee = employees.find((row) => String(row.id) === String(assignmentForm.staffId));
    if (!selectedShift || !selectedEmployee) { setError("Select an active employee and shift."); return; }
    ask("Assign employee shift", selectedEmployee.name + " · " + selectedShift.name + " from " + assignmentForm.effectiveFrom + (assignmentForm.effectiveTo ? " to " + assignmentForm.effectiveTo : " (open-ended)") + ".", "Assign shift", async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.assignShift({
          ...assignmentForm, effectiveTo: assignmentForm.effectiveTo || undefined,
          note: assignmentForm.note.trim() || undefined, confirmPassword: password,
        });
        setNotice("Shift assigned successfully.");
        setAssignmentForm(blankAssignment(todayKey()));
        await refresh();
      } finally { setSaving(false); }
    });
  };
  const submitEndAssignment = (event) => {
    event.preventDefault();
    if (!endAssignment?.id || !endAssignment.effectiveTo) return;
    ask("End employee shift assignment", "The " + endAssignment.shiftName + " assignment will remain active through " + endAssignment.effectiveTo + ".", "Save end date", async (password) => {
      setSaving(true);
      try {
        await employeeAttendanceApi.endShiftAssignment(endAssignment.id, {
          effectiveTo: endAssignment.effectiveTo,
          confirmPassword: password,
        });
        setEndAssignment(null);
        setNotice("Shift assignment end date saved.");
        await refresh();
      } finally { setSaving(false); }
    });
  };

  if (!permissions.balancesView && !permissions.calendarView && !permissions.shiftsView) return null;

  return (
    <div className="space-y-5">
      <header><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · HR CONFIGURATION</p><h3 className="mt-2 text-xl font-semibold text-ink">Leave balances, holidays & shifts</h3><p className="mt-1 text-sm text-ink-muted">Yearly paid-leave entitlements, non-working calendar days and date-effective employee shifts.</p></header>
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {permissions.balancesView && <section className={card + " space-y-4"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-lg font-semibold text-ink">Yearly paid-leave balances</h4><p className="mt-1 text-sm text-ink-muted">Annual, Sick and Casual leave. No default entitlement is assumed; manager must configure each employee's allowance.</p></div><span className="rounded-full bg-[#f1edfb] px-3 py-1 text-xs font-semibold text-[#7157b5]">{year}</span></div>
        {permissions.balancesEdit && <form onSubmit={submitBalance} className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <label className="block xl:col-span-2"><span className="mb-1.5 block text-sm font-medium text-ink">Employee</span><select required className={input} value={balanceForm.staffId} onChange={(e) => setBalanceForm(old => ({ ...old, staffId: e.target.value }))}><option value="">Select employee</option>{employees.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Leave type</span><select className={input} value={balanceForm.leaveType} onChange={(e) => setBalanceForm(old => ({ ...old, leaveType: e.target.value }))}><option>Annual</option><option>Sick</option><option>Casual</option></select></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Entitlement (days)</span><input required min="0" max="366" step="0.5" type="number" className={input} value={balanceForm.entitlementDays} onChange={(e) => setBalanceForm(old => ({ ...old, entitlementDays: e.target.value }))}/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Adjustment (+/−)</span><input min="-366" max="366" step="0.5" type="number" className={input} value={balanceForm.adjustmentDays} onChange={(e) => setBalanceForm(old => ({ ...old, adjustmentDays: e.target.value }))}/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Note</span><input maxLength="500" className={input} value={balanceForm.note} onChange={(e) => setBalanceForm(old => ({ ...old, note: e.target.value }))} placeholder="Policy / adjustment reason"/></label>
          <div className="md:col-span-2 xl:col-span-6 flex justify-end"><button type="submit" className={primary} disabled={saving || !balanceForm.staffId}><ShieldCheck className="h-4 w-4"/>Save entitlement</button></div>
        </form>}
        {balanceData.balances?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3">Type</th><th className="pr-3 text-right">Entitled</th><th className="pr-3 text-right">Adjustment</th><th className="pr-3 text-right">Used</th><th className="pr-3 text-right">Remaining</th>{permissions.balancesEdit && <th className="text-right">Action</th>}</tr></thead><tbody>{balanceData.balances.map((row, i) => <tr key={row.staffId + row.leaveType} className="border-b border-border/70"><td className="py-3 pr-3 font-medium text-ink">{row.staffName}</td><td className="pr-3">{row.leaveType}</td><td className="pr-3 text-right tabular-nums">{row.configured ? row.entitlementDays : <span className="text-amber-700">Not set</span>}</td><td className="pr-3 text-right tabular-nums">{row.adjustmentDays}</td><td className="pr-3 text-right tabular-nums">{row.usedDays}</td><td className="pr-3 text-right font-semibold tabular-nums">{row.configured ? row.remainingDays : "—"}</td>{permissions.balancesEdit && <td className="text-right"><button type="button" className={secondary} onClick={() => editBalance(row)}>Configure</button></td>}</tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No employee records are available for this leave year.</div>}
      </section>}

      {permissions.calendarView && <section className={card + " space-y-4"}>
        <div><h4 className="text-lg font-semibold text-ink">Holiday calendar</h4><p className="mt-1 text-sm text-ink-muted">Public holidays, company closures and optional observances. Calendar entries do not auto-mark attendance or change payroll.</p></div>
        {permissions.calendarCreate && <form onSubmit={submitHoliday} className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Date</span><input required type="date" className={input} value={holidayForm.date} onChange={(e) => setHolidayForm(old => ({ ...old, date: e.target.value }))}/></label>
          <label className="block xl:col-span-2"><span className="mb-1.5 block text-sm font-medium text-ink">Holiday name</span><input required minLength="2" maxLength="120" className={input} value={holidayForm.name} onChange={(e) => setHolidayForm(old => ({ ...old, name: e.target.value }))} placeholder="e.g. Independence Day"/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Category</span><select className={input} value={holidayForm.kind} onChange={(e) => setHolidayForm(old => ({ ...old, kind: e.target.value }))}><option>Public</option><option>Company</option><option>Optional</option></select></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Note</span><input maxLength="500" className={input} value={holidayForm.note} onChange={(e) => setHolidayForm(old => ({ ...old, note: e.target.value }))} placeholder="Optional"/></label>
          <div className="md:col-span-2 xl:col-span-5 flex justify-end"><button type="submit" className={primary} disabled={saving}><Plus className="h-4 w-4"/>Add holiday</button></div>
        </form>}
        {holidayData.holidays?.length ? <div className="divide-y divide-border">{holidayData.holidays.map(row => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#f1edfb] text-[#7157b5]"><CalendarDays className="h-5 w-5"/></span><div><p className="font-semibold text-ink">{row.name}</p><p className="text-xs text-ink-muted">{dateLabel(row.date)} · {row.kind}{row.note ? " · " + row.note : ""}</p></div></div><div className="flex items-center gap-2"><span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (row.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600")}>{row.isActive ? "Active" : "Archived"}</span>{permissions.calendarEdit && <button type="button" className={secondary} disabled={saving} onClick={() => toggleHoliday(row)}>{row.isActive ? "Archive" : "Restore"}</button>}</div></div>)}</div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No holiday entries for {year}.</div>}
      </section>}

      {permissions.shiftsView && <section className={card + " space-y-4"}>
        <div><h4 className="text-lg font-semibold text-ink">Shift scheduling</h4><p className="mt-1 text-sm text-ink-muted">Shift templates use Asia/Karachi time and can be assigned for a defined effective date range.</p><p className="mt-1 text-xs text-ink-muted">Late check-in is marked automatically when an assigned workday starts after its grace period. Shift rosters are separate from the staff login-hours restriction.</p></div>
        {permissions.shiftsCreate && <form onSubmit={submitShift} className="space-y-3 rounded-xl bg-bg p-4">
          <p className="font-semibold text-ink">Create shift template</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block xl:col-span-2"><span className="mb-1.5 block text-sm font-medium text-ink">Shift name</span><input required minLength="2" maxLength="80" className={input} value={shiftForm.name} onChange={(e) => setShiftForm(old => ({ ...old, name: e.target.value }))} placeholder="Day shift"/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Start</span><input required type="time" className={input} value={shiftForm.startTime} onChange={(e) => setShiftForm(old => ({ ...old, startTime: e.target.value }))}/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">End</span><input required type="time" className={input} value={shiftForm.endTime} onChange={(e) => setShiftForm(old => ({ ...old, endTime: e.target.value }))}/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Break (min)</span><input required min="0" max="480" type="number" className={input} value={shiftForm.breakMinutes} onChange={(e) => setShiftForm(old => ({ ...old, breakMinutes: e.target.value }))}/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Late grace (min)</span><input required min="0" max="240" type="number" className={input} value={shiftForm.graceMinutes} onChange={(e) => setShiftForm(old => ({ ...old, graceMinutes: e.target.value }))}/></label>
          </div>
          <div className="flex flex-wrap gap-3">{dayNames.map((day, i) => <label key={day} className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={shiftForm.daysOfWeek.includes(i)} onChange={(e) => setShiftForm(old => ({ ...old, daysOfWeek: e.target.checked ? [...old.daysOfWeek, i].sort() : old.daysOfWeek.filter(value => value !== i) }))}/>{day}</label>)}</div>
          <div className="flex justify-end"><button type="submit" className={primary} disabled={saving}><Plus className="h-4 w-4"/>Create shift</button></div>
        </form>}
        {permissions.shiftsEdit && <form onSubmit={submitAssignment} className="space-y-3 rounded-xl border border-border p-4">
          <p className="font-semibold text-ink">Assign shift to employee</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <label className="block xl:col-span-2"><span className="mb-1.5 block text-sm font-medium text-ink">Employee</span><select required className={input} value={assignmentForm.staffId} onChange={(e) => setAssignmentForm(old => ({ ...old, staffId: e.target.value }))}><option value="">Select employee</option>{employees.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Shift</span><select required className={input} value={assignmentForm.shiftId} onChange={(e) => setAssignmentForm(old => ({ ...old, shiftId: e.target.value }))}><option value="">Select shift</option>{shiftData.shifts.filter(row => row.isActive).map(row => <option key={row.id} value={row.id}>{row.name} ({row.startTime}–{row.endTime})</option>)}</select></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Effective from</span><input required type="date" className={input} value={assignmentForm.effectiveFrom} onChange={(e) => setAssignmentForm(old => ({ ...old, effectiveFrom: e.target.value }))}/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Effective to (optional)</span><input type="date" min={assignmentForm.effectiveFrom} className={input} value={assignmentForm.effectiveTo} onChange={(e) => setAssignmentForm(old => ({ ...old, effectiveTo: e.target.value }))}/></label>
          </div>
          <div className="flex justify-end"><button type="submit" className={primary} disabled={saving || !shiftData.shifts.some(row => row.isActive)}><Clock3 className="h-4 w-4"/>Assign shift</button></div>
        </form>}
        {shiftData.assignments?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3">Shift</th><th className="pr-3">Working days</th><th className="pr-3">Hours</th><th className="pr-3">Effective</th><th>Break / grace</th>{permissions.shiftsEdit && <th className="text-right">Action</th>}</tr></thead><tbody>{shiftData.assignments.map(row => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-medium text-ink">{row.staffName || "You"}</td><td className="pr-3">{row.shiftName}</td><td className="pr-3">{row.daysOfWeek.map(day => dayNames[day]).join(", ")}</td><td className="pr-3 whitespace-nowrap">{row.startTime}–{row.endTime}</td><td className="pr-3 whitespace-nowrap">{dateLabel(row.effectiveFrom)} – {row.effectiveTo ? dateLabel(row.effectiveTo) : "Ongoing"}</td><td>{row.breakMinutes}m / {row.graceMinutes}m</td>{permissions.shiftsEdit && <td className="text-right">{!row.effectiveTo && <button type="button" className={secondary} onClick={() => setEndAssignment({ id: row.id, shiftName: row.shiftName, effectiveFrom: row.effectiveFrom, effectiveTo: row.effectiveFrom > todayKey() ? row.effectiveFrom : todayKey() })}>Set end date</button>}</td>}</tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No shift assignments overlap {period}.</div>}
        {shiftData.shifts?.length > 0 && <div className="flex flex-wrap gap-2">{shiftData.shifts.map(row => <span key={row.id} className="rounded-lg bg-bg px-3 py-2 text-xs text-ink">{row.name} · {row.startTime}–{row.endTime}{!row.isActive ? " · Archived" : ""}</span>)}</div>}
        {endAssignment && <form onSubmit={submitEndAssignment} className="grid gap-3 rounded-xl border border-border bg-bg p-4 sm:grid-cols-[1fr_auto] sm:items-end"><label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Last active day for {endAssignment.shiftName}</span><input required type="date" min={endAssignment.effectiveFrom} max="2200-12-31" className={input} value={endAssignment.effectiveTo} onChange={(e) => setEndAssignment(old => ({ ...old, effectiveTo: e.target.value }))}/></label><div className="flex gap-2"><button type="button" className={secondary} onClick={() => setEndAssignment(null)}>Cancel</button><button type="submit" className={primary} disabled={saving}><Save className="h-4 w-4"/>Save end date</button></div></form>}
      </section>}

      <div className="flex justify-end"><button type="button" className={secondary} disabled={loading} onClick={refresh}><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")}/>Refresh HR data</button></div>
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
            setError(e.message || "The HR change could not be saved.");
          }
        }}
      />
    </div>
  );
}
