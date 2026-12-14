import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BadgeDollarSign, Boxes,
  Building2, Check, Clock3, FileBarChart, MessageCircle, Package, PackagePlus,
  Camera, Download, Plus, RefreshCw, Send, ShieldCheck, ShoppingBag, Store, Users, Wallet, X,
} from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeOpsApi } from "../../src/services";
import { findStockItemByCode } from "../../src/lib/employeeBarcode";
import EmployeeAttendancePanel from "./EmployeeAttendancePanel";
import BarcodeCameraScanner from "./BarcodeCameraScanner";

const money = (value) => `Rs. ${Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
const date = (value) => value ? new Date(value).toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const dateTime = (value) => value ? new Date(value).toLocaleString("en-PK", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const TEAM_EMOJIS = ["😀","😂","🥰","😍","😊","😉","😎","🤝","👏","🙏","👍","👎","❤️","💜","🔥","🎉","✅","💯","📌","🚀","☕","🌹","✨","🙌","😢","😮","🤔","💪","🎯","📦"];
const inputClass = "w-full rounded-xl border border-border bg-bg px-3.5 py-3 text-sm text-ink outline-none transition focus:border-[#8b78cb] focus:ring-2 focus:ring-[#8b78cb]/15";
const primary = "inline-flex items-center justify-center gap-2 rounded-xl bg-[#30224b] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#46336c] disabled:cursor-not-allowed disabled:opacity-50";
const secondary = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-ink transition hover:bg-bg disabled:opacity-50";
const card = "rounded-2xl border border-border bg-surface p-5 shadow-sm";
const labelClass = "mb-1.5 block text-sm font-medium text-ink";
const Field = ({ label, children, hint }) => <label className="block min-w-0"><span className={labelClass}>{label}</span>{children}{hint && <span className="mt-1.5 block text-xs text-ink-muted">{hint}</span>}</label>;
const Empty = ({ title, detail }) => <div className="rounded-2xl border border-dashed border-border px-5 py-10 text-center"><p className="font-semibold text-ink">{title}</p><p className="mt-1 text-sm text-ink-muted">{detail}</p></div>;
const Status = ({ value }) => {
  const tone = value === "Approved" || value === "Accepted" || value === "Paid" || value === "Active"
    ? "bg-emerald-50 text-emerald-700" : value === "Rejected" || value === "Inactive"
      ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800";
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>{value || "Pending"}</span>;
};

function StockLinesEditor({ lines, onChange, items, showPrice = false, priceLabel = "Unit price (Rs.)" }) {
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanError, setScanError] = useState("");
  const patch = (index, value) => onChange(lines.map((line, i) => i === index ? { ...line, ...value } : line));
  const remove = (index) => onChange(lines.filter((_, i) => i !== index));
  const add = () => onChange([...lines, { itemKey: "", quantity: 1, ...(showPrice ? { unitPrice: "" } : {}) }]);
  const applyScannedCode = (rawCode) => {
    const match = findStockItemByCode(items, rawCode);
    if (match.status === "empty" || match.status === "not_found") {
      setScanError("No available stock item matches this barcode or SKU.");
      return false;
    }
    if (match.status === "ambiguous") {
      setScanError("This barcode matches more than one stock item. Assign a unique barcode or choose the item manually.");
      return false;
    }
    const item = match.item;
    const existingIndex = lines.findIndex((line) => line.itemKey === item.itemKey);
    const currentQuantity = existingIndex >= 0 ? Number(lines[existingIndex].quantity) || 0 : 0;
    const available = Number(item.available ?? 10000);
    if (currentQuantity >= available) {
      setScanError("No more available units remain for " + item.name + ".");
      return false;
    }
    setScanError("");
    if (existingIndex >= 0) {
      onChange(lines.map((line, index) => index === existingIndex
        ? { ...line, quantity: currentQuantity + 1 }
        : line
      ));
    } else if (lines.length >= 30) {
      setScanError("This transaction already contains 30 different items.");
      return false;
    } else {
      onChange([...lines, {
        itemKey: item.itemKey,
        quantity: 1,
        ...(showPrice ? { unitPrice: String(item.price ?? "") } : {}),
      }]);
    }
    setScannerOpen(false);
    return true;
  };
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-semibold text-ink">Items ({lines.length}/30)</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary + " py-2"} onClick={() => { setScanError(""); setScannerOpen(true); }} disabled={lines.length >= 30 && !items.some((item) => lines.some((line) => line.itemKey === item.itemKey))}><Camera className="h-4 w-4"/>Scan barcode</button>
        <button type="button" className={secondary + " py-2"} onClick={add} disabled={lines.length >= 30}><Plus className="h-4 w-4"/>Add item</button>
      </div>
    </div>
    {scanError && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{scanError}</p>}
    {lines.map((line, index) => {
      const selected = items.find((item) => item.itemKey === line.itemKey);
      const usedByOtherLine = new Set(lines.filter((_, i) => i !== index).map((item) => item.itemKey).filter(Boolean));
      const choices = items.filter((item) => !usedByOtherLine.has(item.itemKey) || item.itemKey === line.itemKey);
      return <div key={index} className="grid grid-cols-1 items-end gap-3 rounded-xl border border-border bg-bg/60 p-3 sm:grid-cols-[minmax(0,1fr)_110px_minmax(0,170px)_auto]">
        <Field label={`Item ${index + 1}`}><select required className={inputClass} value={line.itemKey} onChange={(e) => patch(index, { itemKey: e.target.value })}><option value="">Select stock item</option>{choices.map((item) => <option key={item.itemKey} value={item.itemKey}>{item.name} · Available {item.available}</option>)}</select></Field>
        <Field label="Qty"><input required min="1" max={selected?.available || 10000} type="number" className={inputClass} value={line.quantity} onChange={(e) => patch(index, { quantity: e.target.value })}/></Field>
        {showPrice ? <Field label={priceLabel}><input required min="0" type="number" className={inputClass} value={line.unitPrice} onChange={(e) => patch(index, { unitPrice: e.target.value })}/></Field> : <div className="hidden sm:block"/>}
        <button type="button" className="inline-flex h-[46px] items-center justify-center rounded-xl border border-rose-200 px-3 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-40" title="Remove item" aria-label={`Remove item ${index + 1}`} onClick={() => remove(index)} disabled={lines.length === 1}><X className="h-4 w-4"/></button>
      </div>;
    })}
    {scannerOpen && <BarcodeCameraScanner onDetected={applyScannedCode} onClose={() => setScannerOpen(false)}/>}
  </div>;
}

function downloadCsv(filename, rows) {
  if (!rows?.length) return false;
  const columns = Object.keys(rows[0]);
  const cell = (value) => '"' + (value == null ? "" : String(value)).replace(/"/g, '""') + '"';
  const content = [columns.map(cell).join(","), ...rows.map((row) => columns.map((key) => cell(row[key])).join(","))].join("\r\n");
  const blob = new Blob([String.fromCharCode(0xFEFF), content], { type: "text/csv;charset=utf-8" });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; link.style.display = "none";
  document.body.appendChild(link); link.click(); link.remove();
  window.URL.revokeObjectURL(url);
  return true;
}

const Stat = ({ icon: Icon, title, value, note }) => <div className={card}><div className="flex items-start justify-between gap-3"><div><p className="text-sm text-ink-muted">{title}</p><p className="mt-2 text-2xl font-semibold tracking-tight text-ink">{value}</p>{note && <p className="mt-1 text-xs text-ink-muted">{note}</p>}</div><span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#f1edfb] text-[#7157b5]"><Icon className="h-5 w-5"/></span></div></div>;

export default function AgentOperationsPage() {
  const { user, can } = useAuth();
  const permissions = useMemo(() => ({
    franchises: can("franchises.view"),
    createFranchise: can("franchises.create"),
    supplies: can("franchiseSupplies.view"),
    createSupply: can("franchiseSupplies.create"),
    // Active linked staff can open rooms they belong to; the API enforces membership.
    team: !!user?.staffId || can("teamRoom.view"),
    manageTeam: can("teamRoom.create"),
    postTeam: !!user?.staffId,
    pinTeam: can("teamRoom.edit"),
    people: can("employeeAttendance.view") || can("leaveRequests.view") || can("leaveRequests.create") || can("leaveBalances.view") || can("workCalendar.view") || can("shiftSchedules.view"),
  }), [can]);
  const tabs = [
    { key: "franchises", label: "Franchises", icon: Building2, show: permissions.franchises || permissions.supplies },
    { key: "team", label: "Team room", icon: MessageCircle, show: permissions.team },
    { key: "attendance", label: "Attendance & leave", icon: Clock3, show: permissions.people },
  ].filter((t) => t.show);
  const [tab, setTab] = useState(tabs[0]?.key || "inventory");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  // Catalogue and assigned stock are loaded only for the remaining Franchise Supply form.
  const [catalog, setCatalog] = useState({ products: [], packaging: [] });
  const [stock, setStock] = useState({ stock: [], summary: {} });
  const [franchises, setFranchises] = useState([]);
  const [supplies, setSupplies] = useState([]);
  const [supplyAccess, setSupplyAccess] = useState({ canSeeProfit: false, canSeeCosts: false });
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState("");
  const [messages, setMessages] = useState([]);
  const [franchise, setFranchise] = useState({ name: "", ownerName: "", phone: "", email: "", address: "", city: "" });
  const [supply, setSupply] = useState({ franchiseId: "", paidAmount: 0, lines: [{ itemKey: "", quantity: 1, unitPrice: "" }] });
  const [payment, setPayment] = useState({ id: "", amount: "", method: "Cash", reference: "" });
  const [paymentPassword, setPaymentPassword] = useState("");
  const [messageText, setMessageText] = useState("");
  const [messageKind, setMessageKind] = useState("message");
  const [teamDirectory, setTeamDirectory] = useState([]);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState([]);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [manageMembersOpen, setManageMembersOpen] = useState(false);
  const [addingMemberId, setAddingMemberId] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [editingMessage, setEditingMessage] = useState(null);
  const [messageInfo, setMessageInfo] = useState(null);

  const flash = (text) => { setNotice(text); window.setTimeout(() => setNotice(""), 3500); };
  const exportSupplies = () => downloadCsv("afsana-franchise-ledger.csv", supplies.map((row) => ({
    supplyNumber: row.supplyNumber, franchise: row.franchiseName, date: date(row.suppliedAt),
    items: (row.lines || []).map((line) => line.name + " x " + line.quantity).join(" | "),
    revenue: row.revenue,
    ...(supplyAccess.canSeeCosts ? { cost: row.cost } : {}),
    ...(supplyAccess.canSeeProfit ? { profit: row.profit, margin: row.margin } : {}),
    paid: row.paidAmount, balance: row.balanceDue, status: row.paymentStatus,
  })));

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    const tasks = [];
    const take = (promise, apply) => tasks.push(promise.then(apply));
    if (permissions.createSupply) {
      take(employeeOpsApi.catalog(), setCatalog);
      take(employeeOpsApi.stock({ ...(user?.staffId ? { staffId: user.staffId } : {}) }), setStock);
    }
    if (permissions.franchises) take(employeeOpsApi.franchises({ limit: 50 }), (v) => setFranchises(v.franchises || []));
    if (permissions.supplies) take(employeeOpsApi.franchiseSupplies({ limit: 50 }), (v) => { setSupplies(v.supplies || []); setSupplyAccess({ canSeeProfit: !!v.canSeeProfit, canSeeCosts: !!v.canSeeCosts }); });
    if (permissions.team) {
      take(employeeOpsApi.rooms(), (v) => {
        setRooms(v.rooms || []);
        setRoomId((old) => (v.rooms || []).some((room) => String(room.id) === String(old)) ? old : (v.rooms?.[0]?.id || ""));
      });
      if (permissions.manageTeam) take(employeeOpsApi.teamDirectory(), (v) => setTeamDirectory(v.employees || []));
    }
    const settled = await Promise.allSettled(tasks);
    const failed = settled.find((v) => v.status === "rejected");
    if (failed) setError(failed.reason?.message || "Some information could not be loaded.");
    setLoading(false);
  }, [permissions, user?.staffId]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!roomId || !permissions.team || tab !== "team") return;
    let live = true;
    let busy = false;
    let syncCursor = null;
    const syncMessages = async (fullHistory = false) => {
      if (busy) return;
      busy = true;
      try {
        const read = typeof document !== "undefined" && document.visibilityState === "visible";
        const query = { limit: 100, read };
        if (!fullHistory && syncCursor) {
          query.after = new Date(Date.parse(syncCursor) - 1500).toISOString();
        }
        const result = await employeeOpsApi.messages(roomId, query);
        if (!live) return;
        setMessages((current) => {
          const merged = new Map((fullHistory ? [] : current).map((message) => [String(message.id), message]));
          for (const message of (result.messages || [])) merged.set(String(message.id), message);
          return [...merged.values()].sort((a, b) =>
            Number(!!b.pinned) - Number(!!a.pinned) || new Date(b.createdAt) - new Date(a.createdAt));
        });
        syncCursor = result.syncAt || new Date().toISOString();
      } catch (e) {
        if (live) setError(e.message || "Could not sync Team Room messages.");
      } finally {
        busy = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncMessages(true);
    };
    syncMessages(true);
    const timer = window.setInterval(() => syncMessages(false), 1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [roomId, permissions.team, tab]);

  const catalogByKey = useMemo(() => new Map((catalog.products || []).map((item) => [item.itemKey, item])), [catalog.products]);
  const ownStock = useMemo(() => (stock.stock || [])
    .filter((item) => String(item.staffId) === String(user?.staffId))
    .map((item) => {
      const product = catalogByKey.get(item.itemKey);
      return { ...item, barcode: product?.barcode || "", price: product?.price || 0 };
    }), [stock, user?.staffId, catalogByKey]);
  const stockByKey = useMemo(() => new Map(ownStock.map((s) => [s.itemKey, s])), [ownStock]);
  const selectableTeamMembers = useMemo(() => teamDirectory, [teamDirectory]);
  const selectedRoom = useMemo(
    () => rooms.find((room) => String(room.id) === String(roomId)) || null,
    [rooms, roomId],
  );
  const selectedRoomMemberIds = useMemo(
    () => new Set((selectedRoom?.memberIds || []).map((memberId) => String(memberId))),
    [selectedRoom],
  );
  const availableSaleStock = ownStock.filter((s) => s.available > 0);
  const submit = async (action, body, success) => {
    setSaving(true); setError("");
    try { await action(body); flash(success); await refresh(); return true; }
    catch (e) { setError(e.message || "Could not save this record."); return false; }
    finally { setSaving(false); }
  };

  const createFranchise = (e) => {
    e.preventDefault();
    submit(employeeOpsApi.createFranchise, { ...franchise, email: franchise.email || undefined }, "Franchise added to your network.");
    setFranchise({ name: "", ownerName: "", phone: "", email: "", address: "", city: "" });
  };
  const createSupply = async (e) => {
    e.preventDefault();
    const lines = supply.lines.map((line) => ({ itemKey: line.itemKey, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice) }));
    if (!supply.franchiseId || !lines.length || lines.some((line) => !line.itemKey || !Number.isInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.unitPrice) || line.unitPrice < 0)) {
      setError("Choose a franchise and complete every supply item with a valid price."); return;
    }
    for (const line of lines) {
      const item = stockByKey.get(line.itemKey);
      if (!item || line.quantity > item.available) { setError(`Not enough available stock for ${item?.name || line.itemKey}.`); return; }
    }
    const saved = await submit(employeeOpsApi.createFranchiseSupply, {
      franchiseId: supply.franchiseId, lines, paidAmount: Number(supply.paidAmount) || 0,
    }, "Franchise supply saved. Profit and balance calculated.");
    if (saved) setSupply({ franchiseId: "", paidAmount: 0, lines: [{ itemKey: "", quantity: 1, unitPrice: "" }] });
  };
  const recordPayment = async (e) => {
    e.preventDefault();
    setSaving(true); setError("");
    try { await employeeOpsApi.addFranchisePayment(payment.id, { amount: Number(payment.amount), method: payment.method, reference: payment.reference, confirmPassword: paymentPassword }); setPayment({ id: "", amount: "", method: "Cash", reference: "" }); setPaymentPassword(""); flash("Franchise payment recorded."); await refresh(); }
    catch (e2) { setError(e2.message || "Could not record the payment."); }
    finally { setSaving(false); }
  };
  const postMessage = async (e) => {
    e.preventDefault();
    const text = messageText.trim();
    if (!roomId || !text) return;
    const roomAtSend = roomId;
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic = {
      id: pendingId, roomId: roomAtSend, authorStaffId: user?.staffId,
      authorName: user?.name || "You", kind: messageKind, text,
      createdAt: new Date().toISOString(), recipientStaffIds: [],
      receipts: [], sending: true,
    };
    setError("");
    setMessages((current) => [optimistic, ...current]);
    setMessageText("");
    setMessageKind("message");
    setShowEmoji(false);
    try {
      const result = await employeeOpsApi.postMessage(roomAtSend, { text, kind: optimistic.kind });
      if (roomAtSend === roomId) {
        setMessages((current) => current.map((message) =>
          String(message.id) === pendingId ? result.message : message));
      }
    } catch (e2) {
      setMessages((current) => current.filter((message) => String(message.id) !== pendingId));
      setMessageText((current) => current || text);
      setError(e2.message || "Could not send message.");
    }
  };
  const createTeamRoom = async (e) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setSaving(true); setError("");
    try {
      const result = await employeeOpsApi.createRoom({ name: groupName.trim(), members: groupMembers });
      const nextId = result.room?.id;
      const v = await employeeOpsApi.rooms();
      setRooms(v.rooms || []);
      if (nextId) setRoomId(nextId);
      setGroupName(""); setGroupMembers([]); setCreateGroupOpen(false);
      flash("Team group created.");
    } catch (e2) { setError(e2.message || "Could not create the team group."); }
    finally { setSaving(false); }
  };
  const addTeamRoomMember = async (staffId) => {
    if (!roomId || !staffId || !permissions.manageTeam || addingMemberId) return;
    const targetRoomId = roomId;
    const staffKey = String(staffId);
    const previousRooms = rooms;
    setAddingMemberId(staffKey);
    setError("");
    setRooms((current) => current.map((room) => {
      if (String(room.id) !== String(targetRoomId)) return room;
      const memberIds = [...new Set([...(room.memberIds || []), staffKey])];
      return { ...room, memberIds, members: Math.max(Number(room.members || 0), memberIds.length) };
    }));
    try {
      const result = await employeeOpsApi.addRoomMembers(targetRoomId, { members: [staffKey] });
      setRooms((current) => current.map((room) => String(room.id) === String(targetRoomId)
        ? { ...room, ...(result.room || {}) } : room));
      flash("Employee added to this team group.");
    } catch (e) {
      setRooms(previousRooms);
      setError(e.message || "Could not add this employee to the team group.");
    } finally { setAddingMemberId(""); }
  };

  const openMessageInfo = async (messageId) => {
    setMessageInfo({ loading: true, recipients: [] });
    try {
      const result = await employeeOpsApi.messageInfo(messageId);
      setMessageInfo(result);
    } catch (e) {
      setMessageInfo(null);
      setError(e.message || "Could not load message information.");
    }
  };

  const saveEditedMessage = async (e) => {
    e.preventDefault();
    if (!editingMessage?.id || !editingMessage.text.trim()) return;
    const target = editingMessage;
    const previous = messages.find((message) => String(message.id) === String(target.id));
    const editedAt = new Date().toISOString();
    setMessages((current) => current.map((message) => String(message.id) === String(target.id)
      ? { ...message, text: target.text.trim(), editedAt } : message));
    setEditingMessage(null);
    try {
      const result = await employeeOpsApi.updateMessage(target.id, { text: target.text.trim() });
      setMessages((current) => current.map((message) => String(message.id) === String(target.id)
        ? { ...message, ...result.message } : message));
    } catch (e2) {
      if (previous) setMessages((current) => current.map((message) => String(message.id) === String(target.id) ? previous : message));
      setError(e2.message || "Could not edit this message.");
    }
  };

  const deleteMessage = async (message, scope) => {
    const prompt = scope === "everyone" ? "Delete this message for everyone in the group?" : "Delete this message only for you?";
    if (!window.confirm(prompt)) return;
    try {
      await employeeOpsApi.deleteMessage(message.id, scope);
      if (scope === "me") {
        setMessages((current) => current.filter((item) => String(item.id) !== String(message.id)));
      } else {
        setMessages((current) => current.map((item) => String(item.id) === String(message.id)
          ? { ...item, text: "", deletedForEveryone: true } : item));
      }
    } catch (e) {
      setError(e.message || "Could not delete this message.");
    }
  };

  const pinMessage = async (id, pinned) => {
    setMessages((current) => current.map((message) => String(message.id) === String(id) ? { ...message, pinned } : message));
    try { await employeeOpsApi.pinMessage(id, pinned); }
    catch (e) {
      setMessages((current) => current.map((message) => String(message.id) === String(id) ? { ...message, pinned: !pinned } : message));
      setError(e.message || "Could not update note.");
    }
  };

  if (!tabs.length) return <div className={card}><p className="text-lg font-semibold text-ink">No operations access assigned</p><p className="mt-2 text-sm text-ink-muted">The administrator has not enabled any Employee Operations modules for this account.</p></div>;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · BUSINESS OPERATIONS</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Employee Operations</h1><p className="mt-2 text-sm text-ink-muted">Welcome, {user?.name || "Team member"}. Your business operations and team work in one place.</p></div>
        <button type="button" onClick={refresh} className={secondary} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}/>Refresh</button>
      </header>
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss"><X className="h-4 w-4"/></button></div>}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.map(({ key, label, icon: Icon }) => <button type="button" key={key} onClick={() => setTab(key)} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition ${tab === key ? "bg-[#30224b] text-white shadow-sm" : "bg-surface text-ink-muted hover:bg-bg"}`}><Icon className="h-4 w-4"/>{label}</button>)}
      </div>

      {tab === "attendance" && permissions.people && <EmployeeAttendancePanel />}

      {tab === "franchises" && (
        <div className="space-y-5">
          {permissions.createFranchise && <form onSubmit={createFranchise} className={card + " space-y-4"}><div><h2 className="text-lg font-semibold text-ink">Add a franchise / retailer</h2><p className="mt-1 text-sm text-ink-muted">The new business will be linked to your agent account.</p></div><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Business / franchise name"><input required className={inputClass} value={franchise.name} onChange={(e) => setFranchise((v) => ({ ...v, name: e.target.value }))}/></Field><Field label="Owner name"><input required className={inputClass} value={franchise.ownerName} onChange={(e) => setFranchise((v) => ({ ...v, ownerName: e.target.value }))}/></Field><Field label="Mobile number"><input required className={inputClass} value={franchise.phone} onChange={(e) => setFranchise((v) => ({ ...v, phone: e.target.value }))}/></Field><Field label="Email (optional)"><input type="email" className={inputClass} value={franchise.email} onChange={(e) => setFranchise((v) => ({ ...v, email: e.target.value }))}/></Field><Field label="City"><input className={inputClass} value={franchise.city} onChange={(e) => setFranchise((v) => ({ ...v, city: e.target.value }))}/></Field><Field label="Address"><input className={inputClass} value={franchise.address} onChange={(e) => setFranchise((v) => ({ ...v, address: e.target.value }))}/></Field></div><button className={primary} disabled={saving}><Plus className="h-4 w-4"/>Add franchise</button></form>}
          {permissions.createSupply && <form onSubmit={createSupply} className={card + " space-y-4"}>
            <div><h2 className="text-lg font-semibold text-ink">Supply items to a franchise</h2><p className="mt-1 text-sm text-ink-muted">Create one wholesale supply with multiple products. Your cost, billed amount and profit are recorded per line.</p></div>
            <Field label="Franchise"><select required className={inputClass} value={supply.franchiseId} onChange={(e) => setSupply((v) => ({ ...v, franchiseId: e.target.value }))}><option value="">Select franchise</option>{franchises.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
            <StockLinesEditor lines={supply.lines} onChange={(lines) => setSupply((v) => ({ ...v, lines }))} items={availableSaleStock} showPrice priceLabel="Franchise unit price (Rs.)"/>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Field label="Payment received now (Rs.)"><input type="number" min="0" className={inputClass} value={supply.paidAmount} onChange={(e) => setSupply((v) => ({ ...v, paidAmount: e.target.value }))}/></Field><div className="rounded-xl bg-[#f4f0fb] p-4 text-sm text-[#443564]"><div className="flex justify-between gap-2"><span>Estimated billed total</span><strong>{money(supply.lines.reduce((sum, line) => sum + Math.max(0, Number(line.quantity) || 0) * Math.max(0, Number(line.unitPrice) || 0), 0))}</strong></div><p className="mt-1 text-xs text-[#70638e]">The final balance is validated by the server.</p></div></div>
            <button className={primary} disabled={saving || !franchises.length}><Store className="h-4 w-4"/>Record supply</button>
          </form>}
          {permissions.franchises && <section className={card}><h2 className="mb-4 text-lg font-semibold text-ink">My franchise network</h2>{!franchises.length ? <Empty title="No franchisees yet" detail="Add a franchise or retailer to start tracking its business."/> : <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">{franchises.map((f) => <div key={f.id} className="rounded-xl border border-border p-4"><div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-ink">{f.name}</p><p className="mt-1 text-sm text-ink-muted">{f.ownerName} · {f.city || "City not set"}</p></div><Status value={f.status}/></div><p className="mt-3 text-sm text-ink-muted">{f.phone}{f.email ? " · "+f.email : ""}</p><p className="mt-1 text-xs text-ink-muted">{f.franchiseNumber}</p></div>)}</div>}</section>}
          {permissions.supplies && <section className={card}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Franchise ledger</h2><p className="mt-1 text-sm text-ink-muted">Billed amounts, profit, payments and remaining balances.</p></div><button type="button" className={secondary + " py-2"} onClick={exportSupplies} disabled={!supplies.length}><Download className="h-4 w-4"/>Export CSV</button></div>{!supplies.length ? <Empty title="No franchise supplies yet" detail="Every wholesale supply and balance will appear here."/> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-ink-muted"><tr><th className="pb-3">Supply / franchise</th><th className="pb-3 text-right">Billed</th>{supplyAccess.canSeeProfit && <th className="pb-3 text-right">Profit</th>}<th className="pb-3 text-right">Received</th><th className="pb-3 text-right">Balance</th><th className="pb-3">Status</th></tr></thead><tbody>{supplies.map((s) => <tr key={s.id} className="border-t border-border"><td className="py-3 font-medium text-ink">{s.supplyNumber}<span className="block text-xs text-ink-muted">{s.franchiseName} · {date(s.suppliedAt)}</span></td><td className="py-3 text-right">{money(s.revenue)}</td>{supplyAccess.canSeeProfit && <td className="py-3 text-right font-semibold text-emerald-700">{money(s.profit)}</td>}<td className="py-3 text-right">{money(s.paidAmount)}</td><td className="py-3 text-right font-semibold">{money(s.balanceDue)}</td><td className="py-3"><Status value={s.paymentStatus}/>{s.balanceDue > 0 && <button className="mt-2 block text-xs font-semibold text-[#7157b5]" onClick={() => setPayment({ id: s.id, amount: String(s.balanceDue), method: "Cash", reference: "" })}>Record payment</button>}</td></tr>)}</tbody></table></div>}</section>}
          {payment.id && <form onSubmit={recordPayment} className={card + " grid grid-cols-1 gap-3 sm:grid-cols-4"}><Field label="Payment amount (Rs.)"><input required type="number" min="1" className={inputClass} value={payment.amount} onChange={(e) => setPayment((v) => ({ ...v, amount: e.target.value }))}/></Field><Field label="Method"><select className={inputClass} value={payment.method} onChange={(e) => setPayment((v) => ({ ...v, method: e.target.value }))}><option>Cash</option><option>Bank Transfer</option><option>Other</option></select></Field><Field label="Reference (optional)"><input className={inputClass} value={payment.reference} onChange={(e) => setPayment((v) => ({ ...v, reference: e.target.value }))}/></Field><Field label="Confirm with your password"><input required type="password" autoComplete="current-password" className={inputClass} value={paymentPassword} onChange={(e) => setPaymentPassword(e.target.value)}/></Field><div className="sm:col-span-4 flex gap-2"><button className={primary} disabled={saving || !paymentPassword}>Save payment</button><button type="button" className={secondary} onClick={() => { setPayment({ id: "", amount: "", method: "Cash", reference: "" }); setPaymentPassword(""); }}>Cancel</button></div></form>}
        </div>
      )}

      {tab === "team" && permissions.team && (
        <div className={card + " space-y-4"}>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">AFSANA Team Room</h2><p className="mt-1 text-sm text-ink-muted">Internal messages and shared notes. No push, SMS or email notifications.</p></div><span className="inline-flex items-center gap-2 rounded-full bg-[#f1edfb] px-3 py-1.5 text-xs font-semibold text-[#7157b5]"><Users className="h-4 w-4"/>Private team space</span></div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Field label="Team group"><select className={inputClass} value={roomId} onChange={(e) => { setRoomId(e.target.value); setManageMembersOpen(false); }} disabled={!rooms.length}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} · {r.members} members</option>)}
            </select></Field>
            <div className="flex flex-wrap gap-2">
              {permissions.manageTeam && roomId && <button type="button" className={secondary} onClick={() => setManageMembersOpen((v) => !v)}><Users className="h-4 w-4"/>Add to this group</button>}
              {permissions.manageTeam && <button type="button" className={secondary} onClick={() => setCreateGroupOpen((v) => !v)}><Plus className="h-4 w-4"/>New group</button>}
            </div>
          </div>
          {createGroupOpen && permissions.manageTeam && <form onSubmit={createTeamRoom} className="space-y-3 rounded-2xl border border-border bg-bg p-4">
            <h3 className="font-semibold text-ink">Create a team group</h3>
            <Field label="Group name"><input required className={inputClass} value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="e.g. AFSANA Sales Team"/></Field>
            <Field label="Add members" hint="All active employees in your staff scope are listed. Select each person once; group membership gives them access to this group.">
              <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-border bg-surface p-3">
                {selectableTeamMembers.length ? selectableTeamMembers.map((member) => (
                  <label key={member.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-white px-3 py-2.5 text-sm transition hover:border-[#b9a8dc]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#7157b5]"
                      checked={groupMembers.includes(String(member.id)) || String(member.id) === String(user?.staffId || "")}
                      disabled={saving || String(member.id) === String(user?.staffId || "")}
                      onChange={(event) => setGroupMembers((current) => event.target.checked
                        ? [...new Set([...current, String(member.id)])]
                        : current.filter((id) => id !== String(member.id)))}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-ink">{member.name}{member.role ? " · " + member.role : ""}</span>
                      {String(member.id) === String(user?.staffId || "") && <span className="block text-xs text-ink-muted">You · included automatically</span>}
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-[#7157b5]">
                      {String(member.id) === String(user?.staffId || "") ? "You" : groupMembers.includes(String(member.id)) ? "Selected" : "Tap to add"}
                    </span>
                  </label>
                )) : (
                  <p className="rounded-lg bg-[#f7f5fa] px-3 py-3 text-sm text-ink-muted">
                    {teamDirectory.length
                      ? "No other employees are in your current Team Room scope. Your own employee profile is included automatically."
                      : "No active employee profiles are available in your Team Room scope."}
                  </p>
                )}
              </div>
              <p className="mt-1 text-xs text-ink-muted">{groupMembers.length + (user?.staffId ? 1 : 0)} selected. Your own employee profile is included automatically when linked.</p>
            </Field>
            <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setCreateGroupOpen(false)}>Cancel</button><button className={primary} disabled={saving || !groupName.trim()}><Users className="h-4 w-4"/>Create group</button></div>
          </form>}
          {manageMembersOpen && permissions.manageTeam && roomId && (
            <section className="space-y-3 rounded-2xl border border-border bg-bg p-4">
              <div>
                <h3 className="font-semibold text-ink">Add members to {selectedRoom?.name || "this group"}</h3>
                <p className="mt-1 text-sm text-ink-muted">Every active employee is listed. Tap Add once to include them in this existing group.</p>
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto rounded-xl border border-border bg-surface p-3">
                {teamDirectory.length ? teamDirectory.map((member) => {
                  const added = selectedRoomMemberIds.has(String(member.id));
                  return (
                    <div key={member.id} className="flex items-center gap-3 rounded-lg border border-border bg-white px-3 py-2.5 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-ink">{member.name}{member.role ? " · " + member.role : ""}</span>
                        {String(member.id) === String(user?.staffId || "") && <span className="block text-xs text-ink-muted">You</span>}
                      </span>
                      <button type="button" className={added ? secondary : primary} disabled={added || addingMemberId === String(member.id)} onClick={() => addTeamRoomMember(member.id)}>
                        {added ? "Added" : addingMemberId === String(member.id) ? "Adding…" : "Add"}
                      </button>
                    </div>
                  );
                }) : <p className="text-sm text-ink-muted">No active employees are available in your staff scope.</p>}
              </div>
            </section>
          )}
          <div className="flex min-h-[350px] flex-col gap-3 rounded-2xl bg-[#f7f5fa] p-4">
            {!messages.length ? <div className="m-auto text-center"><MessageCircle className="mx-auto h-9 w-9 text-[#a99bc9]"/><p className="mt-3 font-semibold text-ink">Start the team conversation</p><p className="mt-1 text-sm text-ink-muted">Shared messages will be visible to this group's members.</p></div> : messages.map((m) => {
              const own = String(m.authorStaffId || "") === String(user?.staffId || "");
              const recipients = (m.recipientStaffIds || []).filter((id) => String(id) !== String(m.authorStaffId));
              const receiptMap = new Map((m.receipts || []).map((receipt) => [String(receipt.staffId), receipt]));
              const deliveredAll = recipients.length > 0 && recipients.every((id) => !!receiptMap.get(String(id))?.deliveredAt);
              const readAll = recipients.length > 0 && recipients.every((id) => !!receiptMap.get(String(id))?.readAt);
              return <div key={m.id} className={`max-w-[92%] rounded-2xl border border-[#e8e2f1] bg-white p-3 shadow-sm sm:max-w-[75%] ${own ? "self-end" : "self-start"}`}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <strong className="text-[#473563]">{m.authorName}</strong>
                  <span className="rounded-full bg-[#f1edfb] px-2 py-0.5 text-[#7157b5]">{m.kind === "note" ? "Shared note" : m.kind === "announcement" ? "Announcement" : "Message"}</span>
                  <span className="text-ink-muted">{date(m.createdAt)}</span>
                  {m.editedAt && <span className="text-ink-muted">Edited</span>}
                  {m.pinned && <span className="rounded-full bg-[#f1edfb] px-2 py-0.5 text-[#7157b5]">Pinned</span>}
                </div>
                {m.deletedForEveryone
                  ? <p className="mt-2 text-sm italic text-ink-muted">This message was deleted.</p>
                  : editingMessage?.id === m.id
                    ? <form onSubmit={saveEditedMessage} className="mt-2 space-y-2">
                        <textarea rows="3" className={inputClass} value={editingMessage.text} onChange={(event) => setEditingMessage((current) => ({ ...current, text: event.target.value }))}/>
                        <div className="flex gap-2"><button className={primary} type="submit">Save edit</button><button className={secondary} type="button" onClick={() => setEditingMessage(null)}>Cancel</button></div>
                      </form>
                    : <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-ink">{m.text}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {own && <span title={readAll ? "Read by everyone" : deliveredAll ? "Delivered to everyone" : m.sending ? "Sending" : "Sent"} className={`text-sm font-semibold ${readAll ? "text-sky-600" : "text-slate-400"}`}>{m.sending ? "◷" : readAll || deliveredAll ? "✓✓" : "✓"}</span>}
                  {own && <button type="button" className="text-xs font-semibold text-[#7157b5]" onClick={() => openMessageInfo(m.id)}>Info</button>}
                  {permissions.pinTeam && <button type="button" className="text-xs font-semibold text-[#7157b5]" onClick={() => pinMessage(m.id, !m.pinned)}>{m.pinned ? "Unpin" : "Pin"}</button>}
                  {own && !m.deletedForEveryone && <button type="button" className="text-xs font-semibold text-[#7157b5]" onClick={() => setEditingMessage({ id: m.id, text: m.text || "" })}>Edit</button>}
                  <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => deleteMessage(m, "me")}>Delete for me</button>
                  {own && !m.deletedForEveryone && <button type="button" className="text-xs font-semibold text-rose-600" onClick={() => deleteMessage(m, "everyone")}>Delete for everyone</button>}
                </div>
              </div>;
            })}
          </div>
          {permissions.postTeam && <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <select className={inputClass + " sm:w-44"} value={messageKind} onChange={(e) => setMessageKind(e.target.value)}><option value="message">Message</option><option value="note">Shared note</option><option value="announcement">Announcement</option></select>
              <button type="button" className={secondary + " py-2"} onClick={() => setShowEmoji((value) => !value)}>😊 Emoji</button>
            </div>
            {showEmoji && <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-3">{TEAM_EMOJIS.map((emoji) => <button key={emoji} type="button" className="rounded-lg p-2 text-xl hover:bg-bg" onClick={() => setMessageText((value) => value + emoji)}>{emoji}</button>)}</div>}
            <form onSubmit={postMessage} className="flex flex-col gap-2 sm:flex-row">
              <textarea required rows="2" className={inputClass + " min-h-[56px] flex-1 resize-y"} placeholder="Write a message or shared note…" value={messageText} onChange={(e) => setMessageText(e.target.value)}/>
              <button className={primary} disabled={!roomId || !messageText.trim()}><Send className="h-4 w-4"/>Send</button>
            </form>
          </div>}
        </div>
      )}

      {messageInfo && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 p-4" onClick={() => setMessageInfo(null)}>
        <section className="w-full max-w-md space-y-4 rounded-2xl bg-surface p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Message info</h2><p className="text-xs text-ink-muted">Delivery and read receipts for this group message.</p></div><button type="button" className="rounded-lg p-2 hover:bg-bg" onClick={() => setMessageInfo(null)}><X className="h-5 w-5"/></button></div>
          {messageInfo.loading ? <p className="py-6 text-sm text-ink-muted">Loading message info…</p> : <>
            <div className="flex gap-4 text-sm"><span><strong>{messageInfo.deliveredCount || 0}</strong> delivered</span><span className="text-sky-600"><strong>{messageInfo.readCount || 0}</strong> read</span></div>
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {(messageInfo.recipients || []).map((person) => <div key={person.staffId} className="rounded-xl border border-border bg-bg p-3">
                <div className="font-medium text-ink">{person.name}</div>
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span className={person.deliveredAt ? "text-ink" : "text-ink-muted"}>✓✓ Delivered {person.deliveredAt ? dateTime(person.deliveredAt) : "—"}</span>
                  <span className={person.readAt ? "font-semibold text-sky-600" : "text-ink-muted"}>✓✓ Read {person.readAt ? dateTime(person.readAt) : "—"}</span>
                </div>
              </div>)}
              {!messageInfo.recipients?.length && <p className="text-sm text-ink-muted">No other group members were recipients of this message.</p>}
            </div>
          </>}
        </section>
      </div>}

    </div>
  );
}
