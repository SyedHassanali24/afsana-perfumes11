import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCheck, CalendarDays, CheckCircle2, Clock3, RefreshCw, ShieldCheck, UserCheck, XCircle } from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeAttendanceApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import EmployeeHRManagementPanel from "./EmployeeHRManagementPanel";

const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";
const input = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#46336c] disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-ink hover:bg-bg disabled:opacity-50";
const moneylessDate = (value) => value ? new Date(value + "T12:00:00+05:00").toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const nowKey = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  return parts.find((part) => part.type === "year").value + "-" + parts.find((part) => part.type === "month").value + "-" + parts.find((part) => part.type === "day").value;
};
const monthNow = () => nowKey().slice(0, 7);
const blankLeave = () => ({ leaveType: "Casual", fromDate: nowKey(), toDate: nowKey(), reason: "" });
const blankRecord = () => ({ staffId: "", date: nowKey(), status: "Absent", note: "" });
const minutesLabel = (value) => {
  const minutes = Number(value || 0);
  return Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
};
const downloadAttendanceCsv = (rows, filename) => {
  if (!rows.length) return false;
  const columns = Object.keys(rows[0]);
  const cell = (value) => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const content = [columns.map(cell).join(','), ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\r\n');
  const blob = new Blob([String.fromCharCode(0xFEFF), content], { type: 'text/csv;charset=utf-8' });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = filename; link.style.display = 'none';
  document.body.appendChild(link); link.click(); link.remove();
  window.URL.revokeObjectURL(url);
  return true;
};
const tone = (status) => status === "Approved" || status === "Present" || status === "Remote"
  ? "bg-emerald-50 text-emerald-700"
  : status === "Rejected" || status === "Absent" || status === "Cancelled"
    ? "bg-rose-50 text-rose-700"
    : status === "Pending" || status === "Late" || status === "Half Day"
      ? "bg-amber-50 text-amber-800"
      : "bg-slate-100 text-slate-700";

function Pill({ value }) {
  return <span className={"inline-flex rounded-full px-2.5 py-1 text-xs font-semibold " + tone(value)}>{value}</span>;
}

function Stat({ icon: Icon, label, value, detail }) {
  return <div className={card}>
    <div className="flex items-start justify-between gap-3">
      <div><p className="text-sm text-ink-muted">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{value}</p>{detail && <p className="mt-1 text-xs text-ink-muted">{detail}</p>}</div>
      <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f1edfb] text-[#7157b5]"><Icon className="h-5 w-5"/></span>
    </div>
  </div>;
}

export default function EmployeeAttendancePanel() {
  const { can, user } = useAuth();
  const canViewAttendance = can("employeeAttendance.view");
  const canSelfAttendance = can("employeeAttendance.create");
  const canEditAttendance = can("employeeAttendance.edit");
  const canViewLeaves = can("leaveRequests.view");
  const canRequestLeave = can("leaveRequests.create");
  const canApproveLeaves = can("leaveRequests.approve");
  const [period, setPeriod] = useState(monthNow);
  const [attendance, setAttendance] = useState({ attendance: [], summary: {}, employees: [], canManage: false });
  const [leaveData, setLeaveData] = useState({ leaveRequests: [], employees: [], canReview: false });
  const [leave, setLeave] = useState(blankLeave);
  const [manual, setManual] = useState(blankRecord);
  const [reviewNote, setReviewNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [confirm, setConfirm] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    const jobs = [];
    if (canViewAttendance) jobs.push(employeeAttendanceApi.attendance({ period }).then(setAttendance));
    if (canViewLeaves) jobs.push(employeeAttendanceApi.leaves({ period }).then(setLeaveData));
    const results = await Promise.allSettled(jobs);
    const failed = results.find((result) => result.status === "rejected");
    if (failed) setError(failed.reason?.message || "Attendance information could not be loaded.");
    setLoading(false);
  }, [period, canViewAttendance, canViewLeaves]);

  useEffect(() => { refresh(); }, [refresh]);

  const employeeList = useMemo(() => {
    const source = attendance.employees?.length ? attendance.employees : (leaveData.employees || []);
    return source;
  }, [attendance.employees, leaveData.employees]);
  const ownToday = useMemo(() => (attendance.attendance || []).find((row) =>
    row.date === nowKey() && String(row.staffId) === String(user?.staffId)
  ), [attendance.attendance, user?.staffId]);
  const viewingCurrentMonth = period === monthNow();
  const pendingLeaves = (leaveData.leaveRequests || []).filter((row) => row.status === "Pending").length;
  const managerAttendance = canEditAttendance && attendance.canManage;
  const managerLeave = canApproveLeaves && leaveData.canReview;
  const monthlyReport = useMemo(() => {
    const map = new Map();
    for (const row of attendance.attendance || []) {
      const key = String(row.staffId);
      const item = map.get(key) || {
        staffId: key, staffName: row.staffName || 'Employee',
        attendanceDays: 0, Present: 0, Late: 0, 'Half Day': 0, Absent: 0, Remote: 0,
        workedMinutes: 0, approvedLeaveDays: 0, unpaidLeaveDays: 0,
      };
      item.attendanceDays += 1;
      item[row.status] = (item[row.status] || 0) + 1;
      item.workedMinutes += Number(row.workedMinutes || 0);
      map.set(key, item);
    }
    for (const leaveRow of leaveData.leaveRequests || []) {
      if (leaveRow.status !== 'Approved') continue;
      const key = String(leaveRow.staffId);
      const item = map.get(key) || {
        staffId: key, staffName: leaveRow.staffName || 'Employee',
        attendanceDays: 0, Present: 0, Late: 0, 'Half Day': 0, Absent: 0, Remote: 0,
        workedMinutes: 0, approvedLeaveDays: 0, unpaidLeaveDays: 0,
      };
      item.approvedLeaveDays += Number(leaveRow.days || 0);
      if (leaveRow.leaveType === 'Unpaid') item.unpaidLeaveDays += Number(leaveRow.days || 0);
      map.set(key, item);
    }
    return [...map.values()].sort((a, b) => a.staffName.localeCompare(b.staffName));
  }, [attendance.attendance, leaveData.leaveRequests]);
  const exportMonthlyReport = () => {
    const rows = monthlyReport.map((row) => ({
      employee: row.staffName,
      attendanceRecords: row.attendanceDays,
      present: row.Present, late: row.Late, halfDay: row['Half Day'],
      absent: row.Absent, remote: row.Remote,
      workedHours: (row.workedMinutes / 60).toFixed(2),
      approvedLeaveDays: row.approvedLeaveDays,
      approvedUnpaidLeaveDays: row.unpaidLeaveDays,
    }));
    if (!downloadAttendanceCsv(rows, 'afsana-attendance-report-' + period + '.csv')) setError('No monthly attendance report is available to export.');
  };

  const checkIn = async () => {
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await employeeAttendanceApi.checkIn();
      setNotice("Check-in recorded for " + result.attendance.date + ".");
      await refresh();
    } catch (e) { setError(e.message || "Check-in could not be saved."); }
    finally { setSaving(false); }
  };
  const checkOut = async () => {
    setSaving(true); setError(""); setNotice("");
    try {
      const result = await employeeAttendanceApi.checkOut();
      setNotice("Check-out recorded. Today's worked time: " + minutesLabel(result.attendance.workedMinutes) + ".");
      await refresh();
    } catch (e) { setError(e.message || "Check-out could not be saved."); }
    finally { setSaving(false); }
  };

  const saveManual = (event) => {
    event.preventDefault();
    if (!manual.staffId) { setError("Select an employee first."); return; }
    setConfirm({
      title: "Save attendance record",
      message: manual.status + " will be recorded for " + manual.date + ". Any prior manual status/note for this employee and date will be replaced.",
      confirmLabel: "Save attendance",
      action: async (password) => {
        setSaving(true);
        try {
          await employeeAttendanceApi.recordAttendance({ ...manual, note: manual.note.trim() || undefined, confirmPassword: password });
          setManual((old) => ({ ...blankRecord(), staffId: old.staffId }));
          setNotice("Attendance record saved.");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const submitLeave = (event) => {
    event.preventDefault();
    if (!leave.reason.trim()) return setError("Add a reason for this leave request.");
    setConfirm({
      title: "Submit leave request",
      message: leave.leaveType + " leave from " + leave.fromDate + " to " + leave.toDate + ". Unpaid leave affects salary only after manager approval.",
      confirmLabel: "Submit request",
      action: async () => {
        setSaving(true);
        try {
          await employeeAttendanceApi.requestLeave({ ...leave, reason: leave.reason.trim() });
          setLeave(blankLeave());
          setNotice("Leave request submitted for review.");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const reviewLeave = (row, status) => {
    if (status === "Rejected" && !reviewNote.trim()) {
      setError("Add a short review note before rejecting a leave request.");
      return;
    }
    setConfirm({
      title: status === "Approved" ? "Approve leave request?" : "Reject leave request?",
      message: row.staffName + " · " + row.leaveType + " · " + row.fromDate + " to " + row.toDate + ".",
      confirmLabel: status === "Approved" ? "Approve leave" : "Reject leave",
      action: async (password) => {
        setSaving(true);
        try {
          await employeeAttendanceApi.reviewLeave(row.id, { status, reviewNote: reviewNote.trim() || undefined, confirmPassword: password });
          setReviewNote("");
          setNotice("Leave request " + status.toLowerCase() + ".");
          await refresh();
        } finally { setSaving(false); }
      },
    });
  };

  const cancelLeave = (row) => setConfirm({
    title: "Cancel leave request?",
    message: row.leaveType + " leave from " + row.fromDate + " to " + row.toDate + " will be cancelled.",
    confirmLabel: "Cancel request",
    action: async () => {
      setSaving(true);
      try {
        await employeeAttendanceApi.cancelLeave(row.id);
        setNotice("Leave request cancelled.");
        await refresh();
      } finally { setSaving(false); }
    },
  });

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · PEOPLE & ATTENDANCE</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-ink">Attendance & leave</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">Daily attendance, employee leave requests and manager approvals. All dates follow Pakistan time.</p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Month</span><input type="month" className={input} value={period} max={monthNow()} onChange={(event) => setPeriod(event.target.value)}/></label>
          <button type="button" className={secondary} onClick={refresh} disabled={loading}><RefreshCw className={"h-4 w-4 " + (loading ? "animate-spin" : "")}/>Refresh</button>
        </div>
      </header>

      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}

      {canViewAttendance && <>
        <section className={card + " space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-lg font-semibold text-ink">Today's attendance</h3><p className="mt-1 text-sm text-ink-muted">{nowKey()} · {ownToday ? "Your attendance status: " + ownToday.status : "No check-in recorded yet."}</p></div>
            {canSelfAttendance && viewingCurrentMonth && <div className="flex flex-wrap gap-2">
              {!ownToday?.checkInAt && <button type="button" className={primary} onClick={checkIn} disabled={saving}><UserCheck className="h-4 w-4"/>Check in</button>}
              {ownToday?.checkInAt && !ownToday?.checkOutAt && <button type="button" className={primary} onClick={checkOut} disabled={saving}><Clock3 className="h-4 w-4"/>Check out</button>}
              {ownToday?.checkOutAt && <Pill value="Completed"/>}
            </div>}
            {canSelfAttendance && !viewingCurrentMonth && <p className="text-xs text-ink-muted">Select the current month to record today's check-in or check-out.</p>}
          </div>
          {ownToday && <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-bg p-3"><p className="text-xs text-ink-muted">Check-in</p><p className="mt-1 font-semibold text-ink">{ownToday.checkInAt ? new Date(ownToday.checkInAt).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "—"}</p></div>
            <div className="rounded-xl bg-bg p-3"><p className="text-xs text-ink-muted">Check-out</p><p className="mt-1 font-semibold text-ink">{ownToday.checkOutAt ? new Date(ownToday.checkOutAt).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "—"}</p></div>
            <div className="rounded-xl bg-bg p-3"><p className="text-xs text-ink-muted">Worked time</p><p className="mt-1 font-semibold text-ink">{minutesLabel(ownToday.workedMinutes)}</p></div>
          </div>}
          <p className="text-xs text-ink-muted">Check-in/out records the logged-in employee only. Managers can correct the daily status below; no background location tracking is used.</p>
        </section>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Stat icon={CalendarDays} label="Attendance days" value={attendance.summary?.total || 0}/>
          <Stat icon={CheckCircle2} label="Present" value={attendance.summary?.Present || 0}/>
          <Stat icon={Clock3} label="Late / half day" value={(attendance.summary?.Late || 0) + (attendance.summary?.["Half Day"] || 0)}/>
          <Stat icon={XCircle} label="Absent" value={attendance.summary?.Absent || 0}/>
          <Stat icon={UserCheck} label="Remote" value={attendance.summary?.Remote || 0}/>
        </div>
        {managerAttendance && <section className={card + " space-y-3"}>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold text-ink">Monthly employee report</h3><p className="mt-1 text-sm text-ink-muted">Recorded attendance, worked time and approved leave for {period}.</p></div><button type="button" className={secondary} onClick={exportMonthlyReport}><CalendarDays className="h-4 w-4"/>Export CSV</button></div>
          {monthlyReport.length ? <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3 text-right">Records</th><th className="pr-3 text-right">Present</th><th className="pr-3 text-right">Late</th><th className="pr-3 text-right">Half day</th><th className="pr-3 text-right">Absent</th><th className="pr-3 text-right">Remote</th><th className="pr-3 text-right">Worked</th><th className="pr-3 text-right">Approved leave</th><th className="text-right">Unpaid leave</th></tr></thead><tbody>{monthlyReport.map(row => <tr key={row.staffId} className="border-b border-border/70"><td className="py-3 pr-3 font-medium text-ink">{row.staffName}</td><td className="pr-3 text-right tabular-nums">{row.attendanceDays}</td><td className="pr-3 text-right tabular-nums">{row.Present}</td><td className="pr-3 text-right tabular-nums">{row.Late}</td><td className="pr-3 text-right tabular-nums">{row['Half Day']}</td><td className="pr-3 text-right tabular-nums">{row.Absent}</td><td className="pr-3 text-right tabular-nums">{row.Remote}</td><td className="pr-3 text-right tabular-nums">{minutesLabel(row.workedMinutes)}</td><td className="pr-3 text-right tabular-nums">{row.approvedLeaveDays}</td><td className="text-right tabular-nums">{row.unpaidLeaveDays}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-ink-muted">No attendance or approved leave records to report for this month.</div>}
          <p className="text-xs text-ink-muted">This report summarizes recorded attendance only; missing check-in records are not automatically treated as absences. Leave is counted in calendar days.</p>
        </section>}

        {managerAttendance && <form onSubmit={saveManual} className={card + " space-y-3"}>
          <div><h3 className="text-lg font-semibold text-ink">Record / correct attendance</h3><p className="mt-1 text-sm text-ink-muted">Manager updates are password-confirmed and audited.</p></div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Employee</span><select required className={input} value={manual.staffId} onChange={(e) => setManual((old) => ({ ...old, staffId: e.target.value }))}><option value="">Select employee</option>{employeeList.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Date</span><input required type="date" max={nowKey()} className={input} value={manual.date} onChange={(e) => setManual((old) => ({ ...old, date: e.target.value }))}/></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Status</span><select className={input} value={manual.status} onChange={(e) => setManual((old) => ({ ...old, status: e.target.value }))}><option>Present</option><option>Late</option><option>Half Day</option><option>Absent</option><option>Remote</option></select></label>
            <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Note</span><input className={input} maxLength={500} value={manual.note} onChange={(e) => setManual((old) => ({ ...old, note: e.target.value }))} placeholder="Optional reason"/></label>
          </div>
          <div className="flex justify-end"><button type="submit" className={primary} disabled={saving || !manual.staffId}><ShieldCheck className="h-4 w-4"/>Save record</button></div>
        </form>}

        <section className={card + " space-y-3"}>
          <div><h3 className="text-lg font-semibold text-ink">Attendance ledger</h3><p className="mt-1 text-sm text-ink-muted">Daily employee attendance for {period}.</p></div>
          {attendance.attendance?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Date</th><th className="pr-3">Employee</th><th className="pr-3">Status</th><th className="pr-3">Check-in</th><th className="pr-3">Check-out</th><th className="pr-3 text-right">Worked</th><th>Note</th></tr></thead><tbody>{attendance.attendance.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3">{moneylessDate(row.date)}</td><td className="pr-3 font-medium text-ink">{row.staffName || "You"}</td><td className="pr-3"><Pill value={row.status}/></td><td className="pr-3">{row.checkInAt ? new Date(row.checkInAt).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "—"}</td><td className="pr-3">{row.checkOutAt ? new Date(row.checkOutAt).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" }) : "—"}</td><td className="pr-3 text-right tabular-nums">{minutesLabel(row.workedMinutes)}</td><td className="text-xs text-ink-muted">{row.note || "—"}</td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No attendance records for this month.</div>}
        </section>
      </>}

      {canRequestLeave && <section className={card + " space-y-4"}>
        <div><h3 className="text-lg font-semibold text-ink">Request leave</h3><p className="mt-1 text-sm text-ink-muted">Annual, Sick and Casual use configured yearly balances. Approved Unpaid leave is deducted from fixed salary; Other is balance-neutral and needs manual payroll handling. Pending requests do not change payroll.</p></div>
        <form onSubmit={submitLeave} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Leave type</span><select className={input} value={leave.leaveType} onChange={(e) => setLeave((old) => ({ ...old, leaveType: e.target.value }))}><option>Annual</option><option>Sick</option><option>Casual</option><option>Unpaid</option><option>Other</option></select></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">From</span><input required type="date" className={input} value={leave.fromDate} onChange={(e) => setLeave((old) => ({ ...old, fromDate: e.target.value }))}/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">To</span><input required type="date" min={leave.fromDate} className={input} value={leave.toDate} onChange={(e) => setLeave((old) => ({ ...old, toDate: e.target.value }))}/></label>
          <label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Reason</span><input required minLength={5} maxLength={500} className={input} value={leave.reason} onChange={(e) => setLeave((old) => ({ ...old, reason: e.target.value }))} placeholder="Reason for leave"/></label>
          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-ink-muted">Approved unpaid leave is deducted from fixed salary only when the monthly payroll draft is generated.</p><button type="submit" className={primary} disabled={saving}><CalendarCheck className="h-4 w-4"/>Submit leave request</button></div>
        </form>
      </section>}

      {canViewLeaves && <section className={card + " space-y-3"}>
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-lg font-semibold text-ink">Leave requests</h3><p className="mt-1 text-sm text-ink-muted">{pendingLeaves} pending request(s) in the selected month.</p></div>{managerLeave && <div className="w-full max-w-sm"><label className="block"><span className="mb-1.5 block text-sm font-medium text-ink">Approval note (required for rejection)</span><input className={input} maxLength={500} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Reason / approval note"/></label></div>}</div>
        {leaveData.leaveRequests?.length ? <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-sm"><thead><tr className="border-b border-border text-left text-xs text-ink-muted"><th className="py-3 pr-3">Employee</th><th className="pr-3">Type</th><th className="pr-3">Dates</th><th className="pr-3 text-right">Days</th><th className="pr-3">Reason / review note</th><th className="pr-3">Status</th><th className="text-right">Action</th></tr></thead><tbody>{leaveData.leaveRequests.map((row) => <tr key={row.id} className="border-b border-border/70"><td className="py-3 pr-3 font-medium text-ink">{row.staffName || "You"}</td><td className="pr-3">{row.leaveType}</td><td className="pr-3 whitespace-nowrap">{moneylessDate(row.fromDate)} – {moneylessDate(row.toDate)}</td><td className="pr-3 text-right tabular-nums">{row.days}</td><td className="pr-3"><p>{row.reason}</p>{row.reviewNote && <p className="mt-1 text-xs text-ink-muted">Review: {row.reviewNote}</p>}</td><td className="pr-3"><Pill value={row.status}/></td><td className="text-right"><div className="flex justify-end gap-2">{managerLeave && row.status === "Pending" && <><button type="button" className={primary + " px-3 py-2"} disabled={saving} onClick={() => reviewLeave(row, "Approved")}>Approve</button><button type="button" className={secondary + " px-3 py-2"} disabled={saving} onClick={() => reviewLeave(row, "Rejected")}>Reject</button></>}{canRequestLeave && row.status === "Pending" && String(row.staffId) === String(user?.staffId) && <button type="button" className={secondary + " px-3 py-2"} disabled={saving} onClick={() => cancelLeave(row)}>Cancel</button>}</div></td></tr>)}</tbody></table></div> : <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-ink-muted">No leave requests overlap this month.</div>}
      </section>}

      {!canViewAttendance && !canViewLeaves && !canRequestLeave && !can("leaveBalances.view") && !can("workCalendar.view") && !can("shiftSchedules.view") && <div className={card}><p className="font-semibold text-ink">No attendance or leave access assigned.</p></div>}

      <EmployeeHRManagementPanel period={period}/>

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
            setError(e.message || "The action could not be completed.");
          }
        }}
      />
    </div>
  );
}
