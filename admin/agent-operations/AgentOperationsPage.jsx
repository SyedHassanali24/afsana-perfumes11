import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Building2, Clock3, MessageCircle, Camera, Download, Plus, RefreshCw, Send,
  Store, Users, X, Paperclip, Mic, MicOff, FileText, Image as ImageIcon,
  Trash2, BarChart3, Video, Phone, Smile,
} from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeOpsApi } from "../../src/services";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import { findStockItemByCode } from "../../src/lib/employeeBarcode";
import EmployeeAttendancePanel from "./EmployeeAttendancePanel";
import BarcodeCameraScanner from "./BarcodeCameraScanner";
import StaffSelfServiceDashboard from "./StaffSelfServiceDashboard";

const money = (value) => `Rs. ${Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 })}`;
const date = (value) => value ? new Date(value).toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const dateTime = (value) => value ? new Date(value).toLocaleString("en-PK", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
const formatTeamBytes = (value) => {
  const bytes = Math.max(0, Number(value) || 0);
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};
const TEAM_EMOJIS = ["😀","😂","🥰","😍","😊","😉","😎","🤝","👏","🙏","👍","👎","❤️","💜","🔥","🎉","✅","💯","📌","🚀","☕","🌹","✨","🙌","😢","😮","🤔","💪","🎯","📦"];
const TEAM_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "👏"];
const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error("The selected file could not be read."));
  reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
  reader.readAsDataURL(file);
});
function TeamAvatar({ name, src, size = "h-9 w-9" }) {
  const initials = String(name || "A").trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return <span className={` ${size} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e9e2f2] text-xs font-bold text-[#58436f]`}>
    {src ? <img src={src} alt={name || "Team member"} className="h-full w-full object-cover" loading="lazy"/> : initials}
  </span>;
}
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

function AdminAgentOperationsPage() {
  const { user, can } = useAuth();
  const permissions = useMemo(() => ({
    franchises: can("franchises.view"),
    createFranchise: can("franchises.create"),
    supplies: can("franchiseSupplies.view"),
    createSupply: can("franchiseSupplies.create"),
    // Active linked staff can open rooms they belong to; the API enforces membership.
    team: !!user?.staffId || can("teamRoom.view"),
    manageTeam: can("teamRoom.create"),
    clearChat: can("backup.export"),
    postTeam: !!user?.staffId,
    pinTeam: can("teamRoom.edit"),
    people: can("employeeAttendance.view") || can("leaveRequests.view") || can("leaveRequests.create") || can("leaveBalances.view") || can("workCalendar.view") || can("shiftSchedules.view"),
  }), [can, user?.staffId]);
  const tabs = [
    { key: "franchises", label: "Franchises", icon: Building2, show: permissions.franchises || permissions.supplies },
    { key: "team", label: "Team room", icon: MessageCircle, show: permissions.team },
    { key: "attendance", label: "Attendance & leave", icon: Clock3, show: permissions.people },
  ].filter((t) => t.show);
  const [tab, setTab] = useState(tabs[0]?.key || "team");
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
  const [teamContacts, setTeamContacts] = useState([]);
  const [createDirectOpen, setCreateDirectOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [clearChatOpen, setClearChatOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupMembers, setGroupMembers] = useState([]);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [manageMembersOpen, setManageMembersOpen] = useState(false);
  const [addingMemberId, setAddingMemberId] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);
  const [editingMessage, setEditingMessage] = useState(null);
  const [messageInfo, setMessageInfo] = useState(null);
  const [selectedMessageIds, setSelectedMessageIds] = useState([]);
  const [pollComposerOpen, setPollComposerOpen] = useState(false);
  const [pollDraft, setPollDraft] = useState({ question: "", options: ["", ""], allowMultiple: false });
  const [recordingVoice, setRecordingVoice] = useState(false);
  const fileInputRef = useRef(null);
  const recorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const voiceUrlRef = useRef([]);
  const attachmentUsageSeenRef = useRef(new Set());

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
    if (permissions.createSupply && user?.staffId) {
      // Franchise supply needs only this employee's assigned stock, not
      // every employee's stock or the removed movement/request histories.
      take(employeeOpsApi.catalog(), setCatalog);
      take(employeeOpsApi.stock({ staffId: user.staffId }), setStock);
    }
    if (permissions.franchises) take(employeeOpsApi.franchises({ limit: 50 }), (v) => setFranchises(v.franchises || []));
    if (permissions.supplies) take(employeeOpsApi.franchiseSupplies({ limit: 50 }), (v) => { setSupplies(v.supplies || []); setSupplyAccess({ canSeeProfit: !!v.canSeeProfit, canSeeCosts: !!v.canSeeCosts }); });
    if (permissions.team) {
      take(employeeOpsApi.rooms(), (v) => {
        setRooms(v.rooms || []);
        setRoomId((old) => (v.rooms || []).some((room) => String(room.id) === String(old)) ? old : (v.rooms?.[0]?.id || ""));
      });
      if (user?.staffId) take(employeeOpsApi.contacts(), (v) => setTeamContacts(v.contacts || []));
      if (permissions.manageTeam) take(employeeOpsApi.teamDirectory(), (v) => setTeamDirectory(v.employees || []));
    }
    const settled = await Promise.allSettled(tasks);
    const failed = settled.find((v) => v.status === "rejected");
    if (failed) setError(failed.reason?.message || "Some information could not be loaded.");
    setLoading(false);
  }, [permissions, user?.staffId]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    setSelectedMessageIds([]);
    return () => {
      if (recorderRef.current?.state && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    };
  }, [roomId]);
  useEffect(() => () => voiceUrlRef.current.forEach((url) => URL.revokeObjectURL(url)), []);
  useEffect(() => {
    if (!roomId || !permissions.team || tab !== "team") return;
    let live = true;
    let busy = false;
    let syncCursor = null;
    let historyClearedAt = null;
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
        const nextHistoryClearedAt = result.historyClearedAt || null;
        const historyWasCleared = historyClearedAt !== nextHistoryClearedAt;
        historyClearedAt = nextHistoryClearedAt;
        if (historyWasCleared) {
          voiceUrlRef.current.forEach((url) => URL.revokeObjectURL(url));
          voiceUrlRef.current = [];
        }
        const newAttachmentMessages = (result.messages || []).filter((message) =>
          (message.attachments || []).length && !attachmentUsageSeenRef.current.has(String(message.id)));
        if (newAttachmentMessages.length) {
          newAttachmentMessages.forEach((message) => attachmentUsageSeenRef.current.add(String(message.id)));
          employeeOpsApi.rooms().then((value) => {
            if (live) setRooms(value.rooms || []);
          }).catch(() => {});
        }
        setMessages((current) => {
          const merged = new Map((fullHistory || historyWasCleared ? [] : current).map((message) => [String(message.id), message]));
          for (const message of (result.messages || [])) merged.set(String(message.id), message);
          return [...merged.values()].sort((a, b) =>
            new Date(a.createdAt) - new Date(b.createdAt));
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
  const availableFranchiseStock = ownStock.filter((s) => s.available > 0);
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
  const sendTeamPayload = async (payload) => {
    if (!roomId || (!String(payload.text || "").trim() && !payload.attachment && !payload.poll)) return false;
    const roomAtSend = roomId;
    const pendingId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimistic = {
      id: pendingId, roomId: roomAtSend, authorStaffId: user?.staffId,
      authorName: user?.name || "You", authorAvatarUrl: user?.avatarUrl || "",
      kind: payload.kind || "message", text: payload.text || "",
      attachments: payload.attachment ? [{ id: pendingId, filename: payload.attachment.filename, contentType: payload.attachment.contentType, size: payload.attachment.size }] : [],
      poll: payload.poll ? { ...payload.poll, options: payload.poll.options.map((text, index) => ({ id: `pending-option-${index}`, text, votes: 0, votedByMe: false })), totalVotes: 0 } : null,
      reactions: [], createdAt: new Date().toISOString(), recipientStaffIds: [],
      receipts: [], sending: true,
    };
    setError("");
    setMessages((current) => [...current, optimistic]);
    try {
      const result = await employeeOpsApi.postMessage(roomAtSend, payload);
      if (roomAtSend === roomId) {
        setMessages((current) => current.map((message) =>
          String(message.id) === pendingId ? result.message : message));
      }
      const addedAttachments = result.message?.attachments || [];
      if (addedAttachments.length) {
        attachmentUsageSeenRef.current.add(String(result.message.id));
        const addedBytes = addedAttachments.reduce((total, file) => total + Number(file.size || 0), 0);
        setRooms((current) => current.map((room) => String(room.id) === String(roomAtSend)
          ? { ...room, attachmentBytes: Number(room.attachmentBytes || 0) + addedBytes, attachmentCount: Number(room.attachmentCount || 0) + addedAttachments.length }
          : room));
      }
      return true;
    } catch (e2) {
      setMessages((current) => current.filter((message) => String(message.id) !== pendingId));
      setError(e2.message || "Could not send this message.");
      return false;
    }
  };
  const postMessage = async (e) => {
    e.preventDefault();
    const text = messageText.trim();
    if (!text) return;
    const saved = await sendTeamPayload({ text, kind: messageKind });
    if (saved) { setMessageText(""); setMessageKind("message"); setShowEmoji(false); }
  };
  const sendChatFile = async (file, asVoice = false) => {
    if (!file || !roomId) return;
    if (file.size > 3 * 1024 * 1024) {
      setError("Team Room attachments are limited to 3 MB each on the current storage setup.");
      return;
    }
    const contentType = String(file.type || "application/octet-stream").split(";")[0].toLowerCase();
    const allowed = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|application\/vnd\.ms-excel|application\/vnd\.ms-powerpoint|text\/(plain|csv)|image\/(jpeg|png|webp)|audio\/(webm|ogg|mpeg|mp4)|video\/(mp4|webm))$/;
    if (!allowed.test(contentType)) { setError("This file type is not supported. Choose a document, picture, audio or MP4/WebM video."); return; }
    try {
      const data = await fileToBase64(file);
      await sendTeamPayload({
        text: asVoice ? "Voice note" : "",
        kind: asVoice ? "audio" : "attachment",
        attachment: { filename: file.name || (asVoice ? "voice-note.webm" : "attachment"), contentType, data },
      });
    } catch (e) { setError(e.message || "Could not read this file."); }
  };
  const handleChatFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await sendChatFile(file, false);
  };
  const startVoiceRecording = async () => {
    if (recordingVoice) {
      recorderRef.current?.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Voice recording is not supported in this browser. Try a recent Chrome or Edge browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported?.(type));
      const recorder = supported ? new MediaRecorder(stream, { mimeType: supported }) : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data?.size) recordedChunksRef.current.push(event.data); };
      recorder.onerror = () => { stream.getTracks().forEach((track) => track.stop()); setRecordingVoice(false); setError("Voice recording failed."); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecordingVoice(false);
        const mime = String(recorder.mimeType || "audio/webm").split(";")[0].toLowerCase();
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        if (!blob.size) return;
        const file = new File([blob], `voice-note-${Date.now()}.${mime === "audio/mp4" ? "m4a" : mime === "audio/ogg" ? "ogg" : "webm"}`, { type: mime });
        await sendChatFile(file, true);
      };
      recorder.start();
      setRecordingVoice(true);
    } catch (e) {
      setError(e.message || "Allow microphone access to record a voice note.");
    }
  };
  const submitTeamPoll = async (event) => {
    event.preventDefault();
    const question = pollDraft.question.trim();
    const options = pollDraft.options.map((item) => item.trim()).filter(Boolean);
    if (!question || options.length < 2) { setError("A poll needs a question and at least two options."); return; }
    const saved = await sendTeamPayload({ text: "", kind: "poll", poll: { question, options, allowMultiple: pollDraft.allowMultiple } });
    if (saved) { setPollDraft({ question: "", options: ["", ""], allowMultiple: false }); setPollComposerOpen(false); }
  };
  const castPollVote = async (messageId, optionId, allowMultiple) => {
    const target = messages.find((item) => String(item.id) === String(messageId));
    if (!target?.poll) return;
    const currentVotes = (target.poll.options || []).filter((option) => option.votedByMe).map((option) => String(option.id));
    const selected = currentVotes.includes(String(optionId))
      ? currentVotes.filter((id) => id !== String(optionId))
      : allowMultiple ? [...currentVotes, String(optionId)] : [String(optionId)];
    try {
      const result = await employeeOpsApi.votePoll(messageId, selected);
      setMessages((current) => current.map((message) => String(message.id) === String(messageId)
        ? { ...message, poll: result.poll } : message));
    } catch (e) { setError(e.message || "Could not submit your poll vote."); }
  };
  const reactToMessage = async (messageId, emoji) => {
    try {
      const result = await employeeOpsApi.toggleReaction(messageId, emoji);
      setMessages((current) => current.map((message) => String(message.id) === String(messageId)
        ? { ...message, reactions: result.reactions || [] } : message));
    } catch (e) { setError(e.message || "Could not add your reaction."); }
  };
  const openTeamAttachment = async (messageId, attachment) => {
    try {
      const result = await employeeOpsApi.messageAttachment(messageId, attachment.id);
      const bytes = Uint8Array.from(atob(result.attachment.data), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes], { type: result.attachment.contentType });
      const url = URL.createObjectURL(blob);
      voiceUrlRef.current.push(url);
      if (String(attachment.contentType).startsWith("audio/")) {
        const player = new Audio(url);
        player.onended = () => { URL.revokeObjectURL(url); voiceUrlRef.current = voiceUrlRef.current.filter((item) => item !== url); };
        await player.play();
      } else {
        const link = document.createElement("a");
        link.href = url; link.download = attachment.filename || "team-attachment";
        document.body.appendChild(link); link.click(); link.remove();
        window.setTimeout(() => { URL.revokeObjectURL(url); voiceUrlRef.current = voiceUrlRef.current.filter((item) => item !== url); }, 30000);
      }
    } catch (e) { setError(e.message || "Could not open this attachment."); }
  };
  const toggleMessageSelection = (messageId) => setSelectedMessageIds((current) =>
    current.includes(String(messageId)) ? current.filter((id) => id !== String(messageId)) : [...current, String(messageId)]);
  const deleteSelectedMessages = async () => {
    if (!selectedMessageIds.length || !window.confirm(`Delete ${selectedMessageIds.length} selected message(s) for you?`)) return;
    const ids = [...selectedMessageIds];
    try {
      await Promise.all(ids.map((id) => employeeOpsApi.deleteMessage(id, "me")));
      setMessages((current) => current.filter((message) => !ids.includes(String(message.id))));
      setSelectedMessageIds([]);
    } catch (e) { setError(e.message || "Could not delete the selected messages."); }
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
  const openDirectChat = async (contact) => {
    if (!contact?.id || !user?.staffId || saving) return;
    setSaving(true); setError("");
    try {
      const result = await employeeOpsApi.createDirect({ staffId: contact.id });
      const nextId = result.room?.id;
      const v = await employeeOpsApi.rooms();
      setRooms(v.rooms || []);
      if (nextId) setRoomId(nextId);
      setMessages([]);
      setCreateDirectOpen(false);
      setCreateGroupOpen(false);
      setManageMembersOpen(false);
      setContactSearch("");
      flash("Private chat opened.");
    } catch (e) {
      setError(e.message || "Could not open this private chat.");
    } finally {
      setSaving(false);
    }
  };

  const clearSelectedChat = async (password) => {
    if (!roomId || !selectedRoom) throw new Error("Choose a conversation first.");
    const result = await employeeOpsApi.clearRoomMessages(roomId, { confirmPassword: password });
    setMessages([]);
    setSelectedMessageIds([]);
    setMessageInfo(null);
    setEditingMessage(null);
    voiceUrlRef.current.forEach((url) => URL.revokeObjectURL(url));
    voiceUrlRef.current = [];
    setRooms((current) => current.map((room) => String(room.id) === String(roomId)
      ? { ...room, attachmentBytes: 0, attachmentCount: 0 }
      : room));
    flash(`Chat permanently cleared for everyone. ${Number(result.deletedMessages || 0)} messages removed and ${formatTeamBytes(result.freedBytes || 0)} freed.`);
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
            <StockLinesEditor lines={supply.lines} onChange={(lines) => setSupply((v) => ({ ...v, lines }))} items={availableFranchiseStock} showPrice priceLabel="Franchise unit price (Rs.)"/>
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
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3">{selectedRoom?.isDirect && <TeamAvatar name={selectedRoom.name} src={selectedRoom.directPartner?.avatarUrl} size="h-11 w-11"/>}<div className="min-w-0"><h2 className="text-lg font-semibold text-ink">{selectedRoom?.isDirect ? selectedRoom.name : "AFSANA Team Room"}</h2><p className="mt-1 text-sm text-ink-muted">{selectedRoom?.isDirect ? "Private one-to-one conversation" : "Internal messages and shared notes. No push, SMS or email notifications."}</p></div></div><div className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-2 rounded-full bg-[#f1edfb] px-3 py-1.5 text-xs font-semibold text-[#7157b5]"><Users className="h-4 w-4"/>Private team space</span>{selectedRoom && <span className="rounded-full bg-bg px-3 py-1.5 text-xs font-semibold text-ink-muted">{formatTeamBytes(selectedRoom.attachmentBytes || 0)} / 3 MB chat storage</span>}</div></div>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <Field label="Conversation"><select className={inputClass} value={roomId} onChange={(e) => { setRoomId(e.target.value); setManageMembersOpen(false); }} disabled={!rooms.length}>
              {rooms.map((r) => <option key={r.id} value={r.id}>{r.isDirect ? r.name + " · Private" : r.name + " · " + r.members + " members"}</option>)}
            </select></Field>
            <div className="flex flex-wrap gap-2">
              {user?.staffId && <button type="button" className={secondary} onClick={() => { setCreateDirectOpen((v) => !v); setCreateGroupOpen(false); setManageMembersOpen(false); }}><MessageCircle className="h-4 w-4"/>New private chat</button>}
              {permissions.manageTeam && roomId && !selectedRoom?.isDirect && <button type="button" className={secondary} onClick={() => setManageMembersOpen((v) => !v)}><Users className="h-4 w-4"/>Add to this group</button>}
              {permissions.manageTeam && <button type="button" className={secondary} onClick={() => { setCreateGroupOpen((v) => !v); setCreateDirectOpen(false); }}><Plus className="h-4 w-4"/>New group</button>}
              {permissions.clearChat && roomId && <button type="button" className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50" onClick={() => setClearChatOpen(true)}><Trash2 className="h-4 w-4"/>Clear this chat</button>}
            </div>
          </div>
          {createDirectOpen && user?.staffId && (
            <section className="space-y-3 rounded-2xl border border-[#e8e2f1] bg-[#faf8fc] p-4">
              <div>
                <h3 className="font-semibold text-[#30224b]">Start a private chat</h3>
                <p className="mt-1 text-sm text-ink-muted">Select an active AFSANA team member. Only you and that employee can read this conversation.</p>
              </div>
              <input className={inputClass} value={contactSearch} onChange={(e) => setContactSearch(e.target.value)} placeholder="Search employees by name or department…"/>
              <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-border bg-white p-2">
                {teamContacts.filter((contact) => (contact.name + " " + contact.department + " " + contact.jobTitle).toLowerCase().includes(contactSearch.trim().toLowerCase())).map((contact) => (
                  <div key={contact.id} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
                    <TeamAvatar name={contact.name} src={contact.avatarUrl} size="h-10 w-10"/>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink">{contact.name}</div>
                      <div className="truncate text-xs text-ink-muted">{contact.jobTitle || contact.department || "AFSANA team member"}</div>
                    </div>
                    <button type="button" className={primary + " py-2"} onClick={() => openDirectChat(contact)} disabled={saving}>Chat</button>
                  </div>
                ))}
                {!teamContacts.length && <p className="px-3 py-4 text-center text-sm text-ink-muted">No other active team members are available.</p>}
                {!!teamContacts.length && !teamContacts.some((contact) => (contact.name + " " + contact.department + " " + contact.jobTitle).toLowerCase().includes(contactSearch.trim().toLowerCase())) && <p className="px-3 py-4 text-center text-sm text-ink-muted">No employees match this search.</p>}
              </div>
              <div className="flex justify-end"><button type="button" className={secondary} onClick={() => { setCreateDirectOpen(false); setContactSearch(""); }}>Close</button></div>
            </section>
          )}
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
                    <TeamAvatar name={member.name} src={member.avatarUrl} size="h-9 w-9"/>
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
                      <TeamAvatar name={member.name} src={member.avatarUrl} size="h-9 w-9"/>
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
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e8e2f1] bg-white px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex -space-x-3">
                {(selectedRoom?.memberProfiles || []).slice(0, 4).map((member) => <TeamAvatar key={member.id} name={member.name} src={member.avatarUrl} size="h-9 w-9 ring-2 ring-white"/>)}
                {!selectedRoom?.memberProfiles?.length && <TeamAvatar name={user?.name} src={user?.avatarUrl} size="h-9 w-9 ring-2 ring-white"/>}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#30224b]">{selectedRoom?.name || "AFSANA Team"}</div>
                <div className="text-xs text-ink-muted">{selectedRoom?.members || 0} members · Team conversation</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" disabled title="Group calling needs a production call provider to be connected." className={secondary + " py-2 opacity-50"}><Phone className="h-4 w-4"/></button>
              <button type="button" disabled title="Group video calling needs a production call provider to be connected." className={secondary + " py-2 opacity-50"}><Video className="h-4 w-4"/></button>
            </div>
          </div>
          {selectedMessageIds.length > 0 && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#d9cbed] bg-[#f4eff9] px-3 py-2">
            <span className="mr-auto text-sm font-semibold text-[#473563]">{selectedMessageIds.length} selected</span>
            {selectedMessageIds.length === 1 && messages.find((message) => String(message.id) === selectedMessageIds[0] && String(message.authorStaffId) === String(user?.staffId))
              && <button type="button" className={secondary + " py-2"} onClick={() => openMessageInfo(selectedMessageIds[0])}>Info</button>}
            <button type="button" className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-3 py-2 text-sm font-semibold text-white" onClick={deleteSelectedMessages}><Trash2 className="h-4 w-4"/>Delete</button>
            <button type="button" className={secondary + " py-2"} onClick={() => setSelectedMessageIds([])}>Cancel</button>
          </div>}
          <div className="flex min-h-[430px] max-h-[70vh] flex-col gap-3 overflow-y-auto rounded-2xl border border-[#eee8df] bg-[#f6f2eb] p-3 sm:p-5" style={{ backgroundImage: "radial-gradient(#e8e1d8 0.7px, transparent 0.7px)", backgroundSize: "16px 16px" }}>
            {!messages.length ? <div className="m-auto max-w-sm rounded-2xl bg-white/90 p-6 text-center shadow-sm"><MessageCircle className="mx-auto h-9 w-9 text-[#8b78cb]"/><p className="mt-3 font-semibold text-[#30224b]">Start the team conversation</p><p className="mt-1 text-sm text-ink-muted">Messages, voice notes, documents and polls will appear here.</p></div> : messages.map((m) => {
              const own = String(m.authorStaffId || "") === String(user?.staffId || "");
              const recipients = (m.recipientStaffIds || []).filter((id) => String(id) !== String(m.authorStaffId));
              const receiptMap = new Map((m.receipts || []).map((receipt) => [String(receipt.staffId), receipt]));
              const deliveredAll = recipients.length > 0 && recipients.every((id) => !!receiptMap.get(String(id))?.deliveredAt);
              const readAll = recipients.length > 0 && recipients.every((id) => !!receiptMap.get(String(id))?.readAt);
              const selected = selectedMessageIds.includes(String(m.id));
              return <div key={m.id} className={`flex max-w-full items-end gap-2 ${own ? "flex-row-reverse self-end" : "self-start"}`}>
                <TeamAvatar name={m.authorName} src={m.authorAvatarUrl} size="h-8 w-8"/>
                <article className={`min-w-0 max-w-[88%] rounded-2xl border px-3 py-2 shadow-sm sm:max-w-[78%] ${own ? "rounded-br-sm border-[#c8eac4] bg-[#dcf8d6]" : "rounded-bl-sm border-[#ebe6df] bg-white"} ${selected ? "ring-2 ring-[#8b78cb]" : ""}`}>
                  {!own && <div className="mb-1 text-xs font-bold text-[#4b70b6]">{m.authorName}</div>}
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[#77736f]">
                    {m.kind !== "message" && <span className="font-semibold text-[#7157b5]">{m.kind === "note" ? "Shared note" : m.kind === "announcement" ? "Announcement" : m.kind === "poll" ? "Poll" : m.kind === "audio" ? "Voice note" : "Attachment"}</span>}
                    {m.editedAt && <span>Edited</span>}
                    {m.pinned && <span className="text-[#7157b5]">Pinned</span>}
                  </div>
                  {m.deletedForEveryone
                    ? <p className="text-sm italic text-[#77736f]">This message was deleted.</p>
                    : editingMessage?.id === m.id
                      ? <form onSubmit={saveEditedMessage} className="space-y-2">
                          <textarea rows="3" className={inputClass} value={editingMessage.text} onChange={(event) => setEditingMessage((current) => ({ ...current, text: event.target.value }))}/>
                          <div className="flex gap-2"><button className={primary} type="submit">Save</button><button className={secondary} type="button" onClick={() => setEditingMessage(null)}>Cancel</button></div>
                        </form>
                      : <>
                        {m.text && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#252421]">{m.text}</p>}
                        {(m.attachments || []).map((attachment) => <div key={attachment.id} className="mt-2 flex min-w-[210px] items-center gap-3 rounded-xl border border-black/5 bg-white/70 p-3">
                          <span className="rounded-lg bg-[#eee8f5] p-2 text-[#594477]">{String(attachment.contentType).startsWith("image/") ? <ImageIcon className="h-5 w-5"/> : String(attachment.contentType).startsWith("audio/") ? <Mic className="h-5 w-5"/> : <FileText className="h-5 w-5"/>}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold text-[#30224b]">{attachment.filename}</span><span className="text-xs text-ink-muted">{(attachment.size / 1024).toFixed(0)} KB</span></span>
                          <button type="button" className="rounded-lg p-2 text-[#7157b5] hover:bg-[#f3eff8]" title={String(attachment.contentType).startsWith("audio/") ? "Play voice note" : "Download file"} onClick={() => openTeamAttachment(m.id, attachment)}>{String(attachment.contentType).startsWith("audio/") ? <Mic className="h-4 w-4"/> : <Download className="h-4 w-4"/>}</button>
                        </div>)}
                        {m.poll && <div className="mt-2 min-w-[220px] rounded-xl border border-[#e7e0ee] bg-white/90 p-3">
                          <div className="mb-2 flex items-center gap-2 font-semibold text-[#30224b]"><BarChart3 className="h-4 w-4"/> {m.poll.question}</div>
                          {(m.poll.options || []).map((option) => {
                            const total = Number(m.poll.totalVotes || 0);
                            const percent = total ? Math.round(Number(option.votes || 0) / total * 100) : 0;
                            return <button key={option.id} type="button" className={`mb-2 block w-full rounded-lg border px-3 py-2 text-left text-sm ${option.votedByMe ? "border-[#7157b5] bg-[#f3eff8]" : "border-[#e8e2ef] bg-white"}`} onClick={() => castPollVote(m.id, option.id, !!m.poll.allowMultiple)}>
                              <span className="flex items-center justify-between gap-2"><span>{option.votedByMe ? "✓ " : ""}{option.text}</span><span className="text-xs text-ink-muted">{percent}% · {option.votes}</span></span>
                              <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-[#eeeaf2]"><span className="block h-full rounded-full bg-[#8b78cb]" style={{ width: `${percent}%` }}/></span>
                            </button>;
                          })}
                          <div className="text-[11px] text-ink-muted">{m.poll.totalVotes || 0} votes {m.poll.allowMultiple ? "· multiple choices allowed" : ""}</div>
                        </div>}
                      </>}
                  {(m.reactions || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1">{TEAM_REACTIONS.filter((emoji) => m.reactions.some((reaction) => reaction.emoji === emoji)).map((emoji) => <button key={emoji} type="button" className="rounded-full border border-[#e6dfee] bg-white px-2 py-0.5 text-xs" onClick={() => reactToMessage(m.id, emoji)}>{emoji} {m.reactions.filter((reaction) => reaction.emoji === emoji).length}</button>)}</div>}
                  <div className="mt-1 flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[11px] text-[#77736f]">
                    {own && <span title={readAll ? "Read by everyone" : deliveredAll ? "Delivered to everyone" : m.sending ? "Sending" : "Sent"} className={readAll ? "font-bold text-sky-600" : ""}>{m.sending ? "◷" : readAll || deliveredAll ? "✓✓" : "✓"}</span>}
                    <span>{new Date(m.createdAt).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-black/5 pt-2">
                    <button type="button" className="text-[11px] font-semibold text-[#7157b5]" onClick={() => toggleMessageSelection(m.id)}>{selected ? "Selected" : "Select"}</button>
                    {own && <button type="button" className="text-[11px] font-semibold text-[#7157b5]" onClick={() => openMessageInfo(m.id)}>Info</button>}
                    {permissions.pinTeam && <button type="button" className="text-[11px] font-semibold text-[#7157b5]" onClick={() => pinMessage(m.id, !m.pinned)}>{m.pinned ? "Unpin" : "Pin"}</button>}
                    {own && !m.deletedForEveryone && m.kind !== "poll" && <button type="button" className="text-[11px] font-semibold text-[#7157b5]" onClick={() => setEditingMessage({ id: m.id, text: m.text || "" })}>Edit</button>}
                    <button type="button" className="text-[11px] font-semibold text-rose-600" onClick={() => deleteMessage(m, "me")}>Delete</button>
                    <div className="ml-auto flex items-center gap-1">
                      {TEAM_REACTIONS.slice(0, 4).map((emoji) => <button key={emoji} type="button" title={`React ${emoji}`} className="rounded-md px-1 text-sm hover:bg-white/80" onClick={() => reactToMessage(m.id, emoji)}>{emoji}</button>)}
                    </div>
                  </div>
                  {(own || permissions.pinTeam) && !m.deletedForEveryone && <button type="button" className="mt-1 text-[11px] font-semibold text-rose-600" onClick={() => deleteMessage(m, "everyone")}>{own ? "Delete for everyone" : "Admin delete for everyone"}</button>}
                </article>
              </div>;
            })}
          </div>
          {permissions.postTeam && <div className="space-y-3 rounded-2xl border border-[#e8e2f1] bg-white p-3">
            <div className="flex flex-wrap items-center gap-2">
              <select className={inputClass + " sm:w-44"} value={messageKind} onChange={(e) => setMessageKind(e.target.value)}><option value="message">Message</option><option value="note">Shared note</option><option value="announcement">Announcement</option></select>
              <button type="button" className={secondary + " py-2"} onClick={() => setShowEmoji((value) => !value)}><Smile className="h-4 w-4"/> Emoji</button>
              <button type="button" className={secondary + " py-2"} onClick={() => fileInputRef.current?.click()}><Paperclip className="h-4 w-4"/> Document</button>
              <input ref={fileInputRef} type="file" className="hidden" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,image/jpeg,image/png,image/webp,audio/*,video/mp4,video/webm" onChange={handleChatFileChange}/>
              <button type="button" className={secondary + " py-2"} onClick={() => setPollComposerOpen((value) => !value)}><BarChart3 className="h-4 w-4"/> Poll</button>
              <button type="button" className={recordingVoice ? "inline-flex items-center gap-2 rounded-xl bg-rose-600 px-3 py-2 text-sm font-semibold text-white" : secondary + " py-2"} onClick={startVoiceRecording}><Mic className="h-4 w-4"/>{recordingVoice ? "Stop & send voice" : "Voice note"}</button>
            </div>
            {recordingVoice && <p className="text-xs font-semibold text-rose-600">● Recording… tap “Stop & send voice” when finished.</p>}
            {showEmoji && <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-surface p-3">{TEAM_EMOJIS.map((emoji) => <button key={emoji} type="button" className="rounded-lg p-2 text-xl hover:bg-bg" onClick={() => setMessageText((value) => value + emoji)}>{emoji}</button>)}</div>}
            {pollComposerOpen && <form onSubmit={submitTeamPoll} className="space-y-3 rounded-xl border border-[#e8e2f1] bg-[#faf8fc] p-3">
              <div className="font-semibold text-[#30224b]">Create a group poll</div>
              <input required maxLength="240" className={inputClass} placeholder="Ask a question…" value={pollDraft.question} onChange={(e) => setPollDraft((old) => ({ ...old, question: e.target.value }))}/>
              {pollDraft.options.map((option, index) => <div key={index} className="flex gap-2"><input maxLength="100" className={inputClass} placeholder={`Option ${index + 1}`} value={option} onChange={(e) => setPollDraft((old) => ({ ...old, options: old.options.map((value, i) => i === index ? e.target.value : value) }))}/>{pollDraft.options.length > 2 && <button type="button" className={secondary} onClick={() => setPollDraft((old) => ({ ...old, options: old.options.filter((_, i) => i !== index) }))}>×</button>}</div>)}
              <div className="flex flex-wrap items-center justify-between gap-2"><button type="button" className={secondary + " py-2"} disabled={pollDraft.options.length >= 8} onClick={() => setPollDraft((old) => ({ ...old, options: [...old.options, ""] }))}>Add option</button><label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={pollDraft.allowMultiple} onChange={(e) => setPollDraft((old) => ({ ...old, allowMultiple: e.target.checked }))}/>Allow multiple answers</label></div>
              <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => setPollComposerOpen(false)}>Cancel</button><button className={primary} disabled={!pollDraft.question.trim() || pollDraft.options.filter((value) => value.trim()).length < 2}>Create poll</button></div>
            </form>}
            <form onSubmit={postMessage} className="flex items-end gap-2">
              <textarea rows="2" className={inputClass + " min-h-[52px] flex-1 resize-y"} placeholder="Type a message…" value={messageText} onChange={(e) => setMessageText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}/>
              <button className={primary + " h-[48px]"} disabled={!roomId || !messageText.trim()}><Send className="h-4 w-4"/>Send</button>
            </form>
            <p className="text-[11px] text-ink-muted">Each file is limited to 3 MB, and this chat has 3 MB total attachment storage. Clear this chat with the Owner password to free space for everyone.</p>
          </div>}
        </div>
      )}

      <ConfirmPasswordModal
        open={clearChatOpen}
        title="Permanently clear this chat?"
        message="This permanently deletes every message, poll, voice note and attached file in the selected conversation from the backend for everyone. The room and its members stay in place. This cannot be undone."
        confirmLabel="Permanently clear chat"
        danger
        onClose={() => setClearChatOpen(false)}
        onConfirm={clearSelectedChat}
      />
      {messageInfo && <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/55 p-4" onClick={() => setMessageInfo(null)}>
        <section className="w-full max-w-md space-y-4 rounded-2xl bg-surface p-5 shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-ink">Message info</h2><p className="text-xs text-ink-muted">Delivery and read receipts for this group message.</p></div><button type="button" className="rounded-lg p-2 hover:bg-bg" onClick={() => setMessageInfo(null)}><X className="h-5 w-5"/></button></div>
          {messageInfo.loading ? <p className="py-6 text-sm text-ink-muted">Loading message info…</p> : <>
            <div className="flex gap-4 text-sm"><span><strong>{messageInfo.deliveredCount || 0}</strong> delivered</span><span className="text-sky-600"><strong>{messageInfo.readCount || 0}</strong> read</span></div>
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {(messageInfo.recipients || []).map((person) => <div key={person.staffId} className="rounded-xl border border-border bg-bg p-3">
                <div className="flex items-center gap-2"><TeamAvatar name={person.name} src={person.avatarUrl} size="h-8 w-8"/><span className="font-medium text-ink">{person.name}</span></div>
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


export default function AgentOperationsPage({ forceAdminView = false } = {}) {
  const { user, can } = useAuth();
  const inventoryModule = "agent" + String.fromCharCode(73) + "nventory";
  const roleKey = String(user?.role?.key || "").toLowerCase();
  const isAdminRole = user?.role?.isUnrestricted === true || ["owner", "admin", "manager"].includes(roleKey);
  // Ordinary Staff roles also receive limited attendance/leave/team permissions.
  // Those must not divert them away from the simplified staff workspace.
  const hasAdminOperations = isAdminRole || can("staff.edit") || can("roles.edit") || can(inventoryModule + ".approve") || can(inventoryModule + ".manageStock") || can("agentSales.edit") || can("agentCommissions.edit") || can("franchises.view");
  if (!forceAdminView && user?.staffId && !hasAdminOperations) return <StaffSelfServiceDashboard />;
  return <AdminAgentOperationsPage />;
}
