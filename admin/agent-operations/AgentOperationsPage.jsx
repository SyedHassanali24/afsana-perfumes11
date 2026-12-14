import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, BadgeDollarSign, Boxes,
  Building2, Check, Clock3, FileBarChart, MessageCircle, Package, PackagePlus,
  Camera, Download, Plus, RefreshCw, Send, ShieldCheck, ShoppingBag, Store, Users, Wallet, X,
} from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeOpsApi } from "../../src/services";
import { openAgentSaleReceipt } from "./agentReceipt";
import { findStockItemByCode } from "../../src/lib/employeeBarcode";
import AgentCommissionsPanel from "./AgentCommissionsPanel";
import AgentPeriodClosePanel from "./AgentPeriodClosePanel";
import FixedSalaryPayrollPanel from "./FixedSalaryPayrollPanel";
import EmployeeAttendancePanel from "./EmployeeAttendancePanel";
import BarcodeCameraScanner from "./BarcodeCameraScanner";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";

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
    stock: can("agentInventory.view"),
    requestStock: can("agentInventory.create"),
    reviewStock: can("agentInventory.approve"),
    reconcileStock: can("agentInventory.manageStock"),
    sales: can("agentSales.view"),
    profit: can("profit.view"),
    createSale: can("agentSales.create"),
    transfers: can("stockTransfers.view"),
    createTransfer: can("stockTransfers.create"),
    receiveTransfer: can("stockTransfers.receive"),
    franchises: can("franchises.view"),
    createFranchise: can("franchises.create"),
    supplies: can("franchiseSupplies.view"),
    createSupply: can("franchiseSupplies.create"),
    // Active linked staff can open rooms they belong to; the API enforces membership.
    team: !!user?.staffId || can("teamRoom.view"),
    manageTeam: can("teamRoom.create"),
    postTeam: !!user?.staffId,
    pinTeam: can("teamRoom.edit"),
    commissions: can("agentCommissions.view"),
    periods: can("businessPeriods.view"),
    fixedPayroll: can("employeePayroll.view"),
    people: can("employeeAttendance.view") || can("leaveRequests.view") || can("leaveRequests.create") || can("leaveBalances.view") || can("workCalendar.view") || can("shiftSchedules.view"),
  }), [can]);
  const tabs = [
    { key: "inventory", label: "Inventory", icon: Boxes, show: permissions.stock },
    { key: "sales", label: "Sales & profit", icon: BadgeDollarSign, show: permissions.sales },
    { key: "transfers", label: "Stock transfers", icon: ArrowLeftRight, show: permissions.transfers },
    { key: "franchises", label: "Franchises", icon: Building2, show: permissions.franchises || permissions.supplies },
    { key: "team", label: "Team room", icon: MessageCircle, show: permissions.team },
    { key: "commissions", label: "Commissions & payroll", icon: Wallet, show: permissions.commissions },
    { key: "periods", label: "Monthly close", icon: FileBarChart, show: permissions.periods },
    { key: "fixed-payroll", label: "Fixed salary payroll", icon: BadgeDollarSign, show: permissions.fixedPayroll },
    { key: "attendance", label: "Attendance & leave", icon: Clock3, show: permissions.people },
  ].filter((t) => t.show);
  const [tab, setTab] = useState(tabs[0]?.key || "inventory");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [catalog, setCatalog] = useState({ products: [], packaging: [] });
  const [stock, setStock] = useState({ stock: [], summary: {} });
  const [movements, setMovements] = useState([]);
  const [requests, setRequests] = useState([]);
  const [sales, setSales] = useState([]);
  const [salesAccess, setSalesAccess] = useState({ canSeeProfit: false, canSeeCosts: false });
  const [report, setReport] = useState(null);
  const [transfers, setTransfers] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [franchises, setFranchises] = useState([]);
  const [supplies, setSupplies] = useState([]);
  const [supplyAccess, setSupplyAccess] = useState({ canSeeProfit: false, canSeeCosts: false });
  const [rooms, setRooms] = useState([]);
  const [roomId, setRoomId] = useState("");
  const [messages, setMessages] = useState([]);
  const [review, setReview] = useState(null);
  const [confirmPassword, setConfirmPassword] = useState("");
  const [reconcile, setReconcile] = useState(null);
  const [reconcilePassword, setReconcilePassword] = useState("");
  const [requestLine, setRequestLine] = useState({ itemKey: "", kind: "product", variantId: "", name: "", quantity: 1 });
  const [sale, setSale] = useState({ customerName: "", customerPhone: "", customerEmail: "", amountReceived: "", lines: [{ itemKey: "", quantity: 1, unitPrice: "" }] });
  const [transfer, setTransfer] = useState({ toStaffId: "", note: "", lines: [{ itemKey: "", quantity: 1 }] });
  const [transferDecision, setTransferDecision] = useState(null);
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
  const exportSales = () => downloadCsv("afsana-agent-sales.csv", sales.map((row) => ({
    saleNumber: row.saleNumber, date: date(row.soldAt), customer: row.customer?.name, phone: row.customer?.phone,
    items: (row.lines || []).map((line) => line.name + " x " + line.quantity).join(" | "),
    revenue: row.revenue,
    ...(salesAccess.canSeeCosts ? { cost: row.cost } : {}),
    ...(salesAccess.canSeeProfit ? { profit: row.profit, margin: row.margin } : {}),
    paymentStatus: row.paymentStatus, received: row.amountReceived,
  })));
  const exportTransfers = () => downloadCsv("afsana-stock-transfers.csv", transfers.map((row) => ({
    transferNumber: row.transferNumber, from: row.fromName, to: row.toName,
    items: (row.lines || []).map((line) => line.name + " x " + line.quantity).join(" | "),
    date: date(row.createdAt), status: row.status, note: row.note || "",
  })));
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
    if (permissions.stock) {
      take(employeeOpsApi.catalog(), setCatalog);
      take(employeeOpsApi.stock({}), setStock);
      take(employeeOpsApi.stockMovements({ limit: 100 }), (v) => setMovements(v.movements || []));
      take(employeeOpsApi.stockRequests({ limit: 50 }), (v) => setRequests(v.requests || []));
    }
    if (permissions.sales) {
      take(employeeOpsApi.sales({ limit: 50 }), (v) => { setSales(v.sales || []); setSalesAccess({ canSeeProfit: !!v.canSeeProfit, canSeeCosts: !!v.canSeeCosts }); });
      take(employeeOpsApi.monthlyReport({}), setReport);
    }
    if (permissions.transfers) {
      take(employeeOpsApi.transfers({ limit: 50 }), (v) => setTransfers(v.transfers || []));
      take(employeeOpsApi.employees(), (v) => setEmployees(v.employees || []));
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
  }, [permissions]);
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

  const productsAndPack = useMemo(() => [...(catalog.products || []), ...(catalog.packaging || [])], [catalog]);
  const catalogByKey = useMemo(() => new Map((catalog.products || []).map((item) => [item.itemKey, item])), [catalog.products]);
  const ownStock = useMemo(() => (stock.stock || [])
    .filter((item) => String(item.staffId) === String(user?.staffId))
    .map((item) => {
      const product = catalogByKey.get(item.itemKey);
      return { ...item, barcode: product?.barcode || "", price: product?.price || 0 };
    }), [stock, user?.staffId, catalogByKey]);
  const stockByKey = useMemo(() => new Map(ownStock.map((s) => [s.itemKey, s])), [ownStock]);
  const selectedRequestItem = productsAndPack.find((i) => i.itemKey === requestLine.itemKey);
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
  const chooseStockLine = (key, target) => {
    const item = productsAndPack.find((v) => v.itemKey === key);
    if (target === "request" && item) setRequestLine({ itemKey: item.itemKey, kind: item.kind, variantId: item.variantId || "", name: item.name, quantity: 1 });
  };
  const submit = async (action, body, success) => {
    setSaving(true); setError("");
    try { await action(body); flash(success); await refresh(); return true; }
    catch (e) { setError(e.message || "Could not save this record."); return false; }
    finally { setSaving(false); }
  };

  const requestStock = (e) => {
    e.preventDefault();
    const line = selectedRequestItem;
    if (!line) return setError("Choose a product or packaging item.");
    submit(employeeOpsApi.requestStock, { lines: [{ kind: line.kind, variantId: line.variantId, name: line.name, quantity: Number(requestLine.quantity) }] }, "Stock request sent to the admin for approval.");
  };
  const createSale = async (e) => {
    e.preventDefault();
    const lines = sale.lines.map((line) => ({ itemKey: line.itemKey, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice) }));
    if (!lines.length || lines.some((line) => !line.itemKey || !Number.isInteger(line.quantity) || line.quantity < 1 || !Number.isFinite(line.unitPrice) || line.unitPrice < 0)) {
      setError("Complete every sale item with a valid quantity and unit price."); return;
    }
    for (const line of lines) {
      const item = stockByKey.get(line.itemKey);
      if (!item || line.quantity > item.available) { setError(`Not enough available stock for ${item?.name || line.itemKey}.`); return; }
    }
    const saved = await submit(employeeOpsApi.createSale, {
      customer: { name: sale.customerName, phone: sale.customerPhone, email: sale.customerEmail || undefined },
      lines, ...(sale.amountReceived === "" ? {} : { amountReceived: Number(sale.amountReceived) }),
    }, "Sale saved. Stock and profit have been updated.");
    if (saved) setSale({ customerName: "", customerPhone: "", customerEmail: "", amountReceived: "", lines: [{ itemKey: "", quantity: 1, unitPrice: "" }] });
  };
  const createTransfer = async (e) => {
    e.preventDefault();
    const lines = transfer.lines.map((line) => ({ itemKey: line.itemKey, quantity: Number(line.quantity) }));
    if (!transfer.toStaffId || !lines.length || lines.some((line) => !line.itemKey || !Number.isInteger(line.quantity) || line.quantity < 1)) {
      setError("Choose a receiving employee and complete every transfer item."); return;
    }
    for (const line of lines) {
      const item = stockByKey.get(line.itemKey);
      if (!item || line.quantity > item.available) { setError(`Not enough available stock for ${item?.name || line.itemKey}.`); return; }
    }
    const saved = await submit(employeeOpsApi.createTransfer, { toStaffId: transfer.toStaffId, lines, note: transfer.note }, "Transfer sent. All selected stock is reserved until the receiver confirms.");
    if (saved) setTransfer({ toStaffId: "", note: "", lines: [{ itemKey: "", quantity: 1 }] });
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
  const submitReconcile = async (e) => {
    e.preventDefault();
    if (!reconcile) return;
    setSaving(true); setError("");
    try {
      const result = await employeeOpsApi.reconcileStock({
        staffId: reconcile.staffId, itemKey: reconcile.itemKey,
        countedQuantity: Number(reconcile.countedQuantity), note: reconcile.note.trim(),
        confirmPassword: reconcilePassword,
      });
      setReconcile(null); setReconcilePassword("");
      flash(result.adjustment?.unchanged ? "The counted stock already matches the ledger." : "Stock reconciliation saved and added to the audit ledger.");
      await refresh();
    } catch (e2) { setError(e2.message || "Could not reconcile stock."); }
    finally { setSaving(false); }
  };

  const submitReview = async (e) => {
    e.preventDefault();
    if (!review) return;
    setSaving(true); setError("");
    try {
      const costs = (review.request.lines || []).map((line, i) => ({ itemKey: line.itemKey, unitCost: Number(review.costs?.[i] ?? 0) }));
      await employeeOpsApi.reviewStockRequest(review.request.id, { decision: review.decision, note: review.note, costs, confirmPassword });
      setReview(null); setConfirmPassword(""); flash(review.decision === "approve" ? "Stock issued to the agent." : "Stock request rejected."); await refresh();
    } catch (e2) { setError(e2.message || "Could not review the stock request."); }
    finally { setSaving(false); }
  };
  const decideTransfer = async (password) => {
    if (!transferDecision) return;
    setSaving(true); setError("");
    try {
      await employeeOpsApi.receiveTransfer(transferDecision.id, { decision: transferDecision.decision, confirmPassword: password });
      flash(transferDecision.decision === "accept" ? "Incoming stock accepted." : "Transfer rejected.");
      await refresh();
    } catch (e) {
      setError(e.message || "Could not update transfer.");
      throw e;
    } finally { setSaving(false); }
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
        <div><p className="text-xs font-semibold uppercase tracking-[.18em] text-[#8875bd]">AFSANA · BUSINESS OPERATIONS</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Employee Operations</h1><p className="mt-2 text-sm text-ink-muted">Welcome, {user?.name || "Team member"}. Your stock, sales, transfers and team work in one place.</p></div>
        <button type="button" onClick={refresh} className={secondary} disabled={loading}><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}/>Refresh</button>
      </header>
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
      {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{error}</span><button type="button" onClick={() => setError("")} aria-label="Dismiss"><X className="h-4 w-4"/></button></div>}
      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        {tabs.map(({ key, label, icon: Icon }) => <button type="button" key={key} onClick={() => setTab(key)} className={`inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition ${tab === key ? "bg-[#30224b] text-white shadow-sm" : "bg-surface text-ink-muted hover:bg-bg"}`}><Icon className="h-4 w-4"/>{label}</button>)}
      </div>

      {tab === "commissions" && permissions.commissions && <AgentCommissionsPanel />}
      {tab === "periods" && permissions.periods && <AgentPeriodClosePanel />}
      {tab === "fixed-payroll" && permissions.fixedPayroll && <FixedSalaryPayrollPanel />}
      {tab === "attendance" && permissions.people && <EmployeeAttendancePanel />}

      {tab === "inventory" && permissions.stock && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat icon={Package} title="Total perfume units" value={stock.summary?.perfumes || 0}/>
            <Stat icon={ShoppingBag} title="Bags" value={stock.summary?.bags || 0}/>
            <Stat icon={Boxes} title="Boxes" value={stock.summary?.boxes || 0}/>
            <Stat icon={PackagePlus} title="Available units" value={stock.summary?.available || 0} note="Excludes items held for transfer"/>
          </div>
          {permissions.requestStock && <form onSubmit={requestStock} className={card + " space-y-4"}>
            <div><h2 className="text-lg font-semibold text-ink">Request stock from AFSANA</h2><p className="mt-1 text-sm text-ink-muted">Choose a catalogue item and quantity. Stock is added only after admin approval.</p></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_160px_auto]">
              <Field label="Product / packaging"><select className={inputClass} value={requestLine.itemKey} onChange={(e) => { setRequestLine((v) => ({ ...v, itemKey: e.target.value })); chooseStockLine(e.target.value, "request"); }}><option value="">Select an item</option>{(catalog.products || []).map((p) => <option key={p.itemKey} value={p.itemKey}>{p.name} {p.size ? "· "+p.size : ""}</option>)}<optgroup label="Packaging">{(catalog.packaging || []).map((p) => <option key={p.itemKey} value={p.itemKey}>{p.name}</option>)}</optgroup></select></Field>
              <Field label="Quantity"><input className={inputClass} type="number" min="1" max="10000" value={requestLine.quantity} onChange={(e) => setRequestLine((v) => ({ ...v, quantity: e.target.value }))}/></Field>
              <div className="flex items-end"><button className={primary} disabled={saving || !requestLine.itemKey}><Plus className="h-4 w-4"/>Send request</button></div>
            </div>
          </form>}
          <section className={card}><div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-semibold text-ink">My stock ledger</h2><p className="mt-1 text-sm text-ink-muted">Current stock, reserved units and approved acquisition cost.</p></div><span className="text-xs text-ink-muted">{stock.stock?.length || 0} item types</span></div>
            {!stock.stock?.length ? <Empty title="No stock assigned yet" detail="Submit a stock request. It will appear here after approval."/> : <div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-ink-muted"><tr><th className="pb-3">Assigned agent</th><th className="pb-3">Item</th><th className="pb-3">Type</th><th className="pb-3 text-right">Total</th><th className="pb-3 text-right">Reserved</th><th className="pb-3 text-right">Available</th>{stock.canSeeCosts && <th className="pb-3 text-right">Unit cost</th>}{permissions.reconcileStock && <th className="pb-3 text-right">Actions</th>}</tr></thead><tbody>{stock.stock.map((s) => <tr key={String(s.staffId)+":"+s.itemKey} className="border-t border-border"><td className="py-3 text-ink-muted">{s.staffName || user?.name || "—"}</td><td className="py-3 font-medium text-ink">{s.name}<span className="block text-xs text-ink-muted">{s.sku}</span></td><td className="py-3 capitalize text-ink-muted">{s.kind}</td><td className="py-3 text-right tabular-nums">{s.quantity}</td><td className="py-3 text-right tabular-nums">{s.reserved}</td><td className="py-3 text-right font-semibold tabular-nums">{s.available}</td>{stock.canSeeCosts && <td className="py-3 text-right tabular-nums">{money(s.unitCost)}</td>}{permissions.reconcileStock && <td className="py-3 text-right">{(stock.canReconcileAll || String(s.staffId) === String(user?.staffId)) && <button type="button" className="text-xs font-semibold text-[#7157b5] hover:underline" onClick={() => {setReconcile({staffId:s.staffId,itemKey:s.itemKey,staffName:s.staffName,itemName:s.name,currentQuantity:s.quantity,countedQuantity:String(s.quantity),note:""});setReconcilePassword("");}}>Reconcile</button>}</td>}</tr>)}</tbody></table></div>}
          </section>
          <section className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-ink">Stock movement history</h2><p className="mt-1 text-sm text-ink-muted">Latest 100 receipts, sales, transfers, franchise supplies and physical count adjustments.</p></div>
              <button type="button" className={secondary + " py-2"} onClick={() => downloadCsv("afsana-stock-movements.csv", movements.map((row) => ({date:date(row.createdAt),agent:row.staffName,item:row.itemName,type:row.type,change:row.delta,before:row.before,after:row.after,unitCost:row.unitCost,reference:row.refKind,note:row.note})))} disabled={!movements.length}><Download className="h-4 w-4"/>Export CSV</button>
            </div>
            {!movements.length ? <Empty title="No stock movements yet" detail="Every approved receipt, sale, transfer, supply and reconciliation will appear here."/> : <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-ink-muted"><tr><th className="pb-3">Date</th><th className="pb-3">Agent</th><th className="pb-3">Item</th><th className="pb-3">Movement</th><th className="pb-3 text-right">Change</th><th className="pb-3 text-right">Before</th><th className="pb-3 text-right">After</th><th className="pb-3">Reason / reference</th></tr></thead><tbody>{movements.map((m) => <tr key={m.id} className="border-t border-border"><td className="py-3 text-ink-muted">{date(m.createdAt)}</td><td className="py-3 text-ink-muted">{m.staffName || "—"}</td><td className="py-3 font-medium text-ink">{m.itemName}</td><td className="py-3"><span className="rounded-full bg-[#f1edfb] px-2 py-1 text-xs font-medium text-[#7157b5]">{m.type.replace(/_/g," ")}</span></td><td className={m.delta < 0 ? "py-3 text-right font-semibold tabular-nums text-rose-700" : "py-3 text-right font-semibold tabular-nums text-emerald-700"}>{m.delta > 0 ? "+" : ""}{m.delta}</td><td className="py-3 text-right tabular-nums">{m.before}</td><td className="py-3 text-right font-semibold tabular-nums">{m.after}</td><td className="py-3 text-xs text-ink-muted">{m.note || m.refKind || "—"}</td></tr>)}</tbody></table></div>}
          </section>
          <section className={card}><div className="mb-4"><h2 className="text-lg font-semibold text-ink">Stock requests</h2><p className="mt-1 text-sm text-ink-muted">Your requests and admin decisions.</p></div>
            {!requests.length ? <Empty title="No stock requests" detail="New requests will appear here."/> : <div className="space-y-3">{requests.map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div><p className="font-semibold text-ink">{(r.lines || []).map((l) => `${l.name} × ${l.quantity}`).join(", ")}</p><p className="mt-1 text-xs text-ink-muted">{date(r.createdAt)} · {r.reviewNote || r.requestNote || "No notes"}</p></div><Status value={r.status}/>{permissions.reviewStock && r.status === "Pending" && <button className={secondary} onClick={() => setReview({ request: r, decision: "approve", costs: (r.lines || []).map(() => ""), note: "" })}>Review</button>}</div>)}</div>}
          </section>
          {permissions.reviewStock && <section className={card}><div className="mb-3"><h2 className="text-lg font-semibold text-ink">Pending requests</h2><p className="mt-1 text-sm text-ink-muted">Admin approval adds stock to the employee's own ledger.</p></div>{requests.filter((r) => r.status === "Pending").length === 0 ? <Empty title="Nothing awaiting approval" detail="All stock requests have been reviewed."/> : requests.filter((r) => r.status === "Pending").map((r) => <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-3"><div><p className="font-semibold text-ink">{r.staffName}</p><p className="text-sm text-ink-muted">{(r.lines || []).map((l) => `${l.name} × ${l.quantity}`).join(", ")}</p></div><button className={primary} onClick={() => setReview({ request: r, decision: "approve", costs: (r.lines || []).map(() => ""), note: "" })}>Approve / reject</button></div>)}</section>}
        </div>
      )}

      {tab === "sales" && permissions.sales && (
        <div className="space-y-5">
          {report && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"><Stat icon={ShoppingBag} title="Direct sales" value={report.direct?.sales || 0} note="Transactions this month"/><Stat icon={Wallet} title="Revenue" value={money(report.total?.revenue)} />{report.canSeeProfit && <Stat icon={ArrowUpRight} title="Your gross profit" value={money(report.total?.profit)} note={`${report.total?.margin || 0}% margin`}/>}<Stat icon={Clock3} title="Franchise balance due" value={money(report.franchise?.outstanding)} /></div>}
          {permissions.createSale && <form onSubmit={createSale} className={card + " space-y-4"}>
            <div><h2 className="text-lg font-semibold text-ink">Record a customer sale</h2><p className="mt-1 text-sm text-ink-muted">Add several products to one sale. Cost and profit are calculated securely from your assigned stock.</p></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Customer name"><input required className={inputClass} value={sale.customerName} onChange={(e) => setSale((v) => ({ ...v, customerName: e.target.value }))}/></Field>
              <Field label="Customer mobile"><input required className={inputClass} value={sale.customerPhone} onChange={(e) => setSale((v) => ({ ...v, customerPhone: e.target.value }))}/></Field>
              <Field label="Customer email (optional)"><input type="email" className={inputClass} value={sale.customerEmail} onChange={(e) => setSale((v) => ({ ...v, customerEmail: e.target.value }))}/></Field>
            </div>
            <StockLinesEditor lines={sale.lines} onChange={(lines) => setSale((v) => ({ ...v, lines }))} items={availableSaleStock} showPrice/>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Payment received now (Rs.)" hint="Leave blank when the full amount has been received."><input min="0" type="number" className={inputClass} value={sale.amountReceived} onChange={(e) => setSale((v) => ({ ...v, amountReceived: e.target.value }))}/></Field>
              <div className="rounded-xl bg-[#f4f0fb] p-4 text-sm text-[#443564]"><div className="flex justify-between gap-2"><span>Estimated sale total</span><strong>{money(sale.lines.reduce((sum, line) => sum + Math.max(0, Number(line.quantity) || 0) * Math.max(0, Number(line.unitPrice) || 0), 0))}</strong></div><p className="mt-1 text-xs text-[#70638e]">Final totals and profit are recalculated by the server.</p></div>
            </div>
            <button className={primary} disabled={saving || !availableSaleStock.length}><ShoppingBag className="h-4 w-4"/>Save sale</button>
          </form>}
          <section className={card}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-semibold text-ink">Sales history</h2><p className="mt-1 text-sm text-ink-muted">Customer details, revenue and actual profit from each sale.</p></div>
              <button type="button" className={secondary + " py-2"} onClick={exportSales} disabled={!sales.length}><Download className="h-4 w-4"/>Export CSV</button>
            </div>
            {!sales.length ? <Empty title="No sales recorded" detail="Your completed sales will appear here."/> : <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-ink-muted"><tr><th className="pb-3">Sale / customer</th><th className="pb-3">Date</th><th className="pb-3 text-right">Revenue</th>{salesAccess.canSeeCosts && <th className="pb-3 text-right">Cost</th>}{salesAccess.canSeeProfit && <th className="pb-3 text-right">Profit</th>}<th className="pb-3">Payment</th><th className="pb-3 text-right">Receipt</th></tr></thead><tbody>{sales.map((s) => <tr key={s.id} className="border-t border-border"><td className="py-3 font-medium text-ink">{s.saleNumber}<span className="block text-xs text-ink-muted">{s.customer?.name} · {s.customer?.phone}</span></td><td className="py-3 text-ink-muted">{date(s.soldAt)}</td><td className="py-3 text-right">{money(s.revenue)}</td>{salesAccess.canSeeCosts && <td className="py-3 text-right">{money(s.cost)}</td>}{salesAccess.canSeeProfit && <td className="py-3 text-right font-semibold text-emerald-700">{money(s.profit)}</td>}<td className="py-3"><Status value={s.paymentStatus}/></td><td className="py-3 text-right"><button type="button" className="text-xs font-semibold text-[#7157b5] hover:underline" onClick={() => openAgentSaleReceipt(s)}>Print / PDF</button></td></tr>)}</tbody></table></div>}
          </section>
        {report?.canSeeProfit && report?.agentPerformance?.length > 0 && <section className={card}><div className="mb-4"><h2 className="text-lg font-semibold text-ink">Monthly agent performance</h2><p className="mt-1 text-sm text-ink-muted">Direct sales, franchise supplies and profit by employee.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left text-sm"><thead className="text-xs uppercase tracking-wide text-ink-muted"><tr><th className="pb-3">Agent</th><th className="pb-3 text-right">Direct sales</th><th className="pb-3 text-right">Franchise supplies</th><th className="pb-3 text-right">Revenue</th>{report.canSeeCosts && <th className="pb-3 text-right">Cost</th>}<th className="pb-3 text-right">Profit</th><th className="pb-3 text-right">Margin</th><th className="pb-3 text-right">Outstanding</th></tr></thead><tbody>{report.agentPerformance.map((a) => <tr key={a.staffId} className="border-t border-border"><td className="py-3 font-semibold text-ink">{a.staffName}</td><td className="py-3 text-right">{a.directSales}</td><td className="py-3 text-right">{a.franchiseSupplies}</td><td className="py-3 text-right">{money(a.revenue)}</td>{report.canSeeCosts && <td className="py-3 text-right">{money(a.cost)}</td>}<td className="py-3 text-right font-semibold text-emerald-700">{money(a.profit)}</td><td className="py-3 text-right">{a.margin}%</td><td className="py-3 text-right">{money(a.outstanding)}</td></tr>)}</tbody></table></div></section>}
        </div>
      )}

      {tab === "transfers" && permissions.transfers && (
        <div className="space-y-5">
          {permissions.createTransfer && <form onSubmit={createTransfer} className={card + " space-y-4"}>
            <div><h2 className="text-lg font-semibold text-ink">Send stock to another employee</h2><p className="mt-1 text-sm text-ink-muted">Add multiple items to one transfer. Stock is reserved and moves only when accepted.</p></div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Receiving employee"><select required className={inputClass} value={transfer.toStaffId} onChange={(e) => setTransfer((v) => ({ ...v, toStaffId: e.target.value }))}><option value="">Select employee</option>{employees.map((e) => <option key={e.id} value={e.id}>{e.name} {e.username ? "· @"+e.username : ""}</option>)}</select></Field>
              <Field label="Note (optional)"><input className={inputClass} value={transfer.note} onChange={(e) => setTransfer((v) => ({ ...v, note: e.target.value }))}/></Field>
            </div>
            <StockLinesEditor lines={transfer.lines} onChange={(lines) => setTransfer((v) => ({ ...v, lines }))} items={availableSaleStock}/>
            <button className={primary} disabled={saving || !employees.length}><ArrowLeftRight className="h-4 w-4"/>Create transfer</button>
          </form>}
          <section className={card}><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold text-ink">Transfer history</h2><button type="button" className={secondary + " py-2"} onClick={exportTransfers} disabled={!transfers.length}><Download className="h-4 w-4"/>Export CSV</button></div>{!transfers.length ? <Empty title="No stock transfers yet" detail="Transfers sent to you or by you will appear here."/> : <div className="space-y-3">{transfers.map((t) => <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4"><div><p className="font-semibold text-ink">{t.transferNumber} · {t.fromName} → {t.toName}</p><p className="mt-1 text-sm text-ink-muted">{(t.lines || []).map((l) => `${l.name} × ${l.quantity}`).join(", ")}</p><p className="mt-1 text-xs text-ink-muted">{date(t.createdAt)}</p></div><div className="flex items-center gap-2"><Status value={t.status}/>{t.status === "Pending" && t.toStaffId === user?.staffId && permissions.receiveTransfer && <><button className={secondary} disabled={saving} onClick={() => setTransferDecision({ id: t.id, decision: "accept" })}>Accept</button><button className="rounded-xl border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50" disabled={saving} onClick={() => setTransferDecision({ id: t.id, decision: "reject" })}>Reject</button></>}</div></div>)}</div>}</section>
        </div>
      )}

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

      {reconcile && permissions.reconcileStock && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 p-4"><form onSubmit={submitReconcile} className="w-full max-w-lg space-y-4 rounded-2xl bg-surface p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-semibold uppercase tracking-[.16em] text-[#8875bd]">STOCK CONTROL</p><h2 className="mt-1 text-xl font-semibold text-ink">Reconcile physical stock</h2><p className="mt-1 text-sm text-ink-muted">{reconcile.staffName || "Employee"} · {reconcile.itemName}</p></div><button type="button" onClick={() => {setReconcile(null);setReconcilePassword("");}} className="rounded-lg p-2 hover:bg-bg"><X className="h-5 w-5"/></button></div>
        <div className="rounded-xl bg-bg p-3 text-sm"><div className="flex justify-between gap-2"><span className="text-ink-muted">Current ledger quantity</span><strong className="text-ink">{reconcile.currentQuantity}</strong></div><p className="mt-1 text-xs text-ink-muted">Pending transfer reservations cannot be reduced below reserved units.</p></div>
        <Field label="Physical quantity counted"><input required min="0" max="1000000" type="number" className={inputClass} value={reconcile.countedQuantity} onChange={(e) => setReconcile((v) => ({...v,countedQuantity:e.target.value}))}/></Field>
        <Field label="Reason for adjustment"><input required minLength="3" maxLength="500" className={inputClass} value={reconcile.note} onChange={(e) => setReconcile((v) => ({...v,note:e.target.value}))} placeholder="e.g. Physical stock count"/></Field>
        <Field label="Confirm with your password"><input required type="password" autoComplete="current-password" className={inputClass} value={reconcilePassword} onChange={(e) => setReconcilePassword(e.target.value)}/></Field>
        <div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => {setReconcile(null);setReconcilePassword("");}}>Cancel</button><button className={primary} disabled={saving || !reconcilePassword || !reconcile.note.trim()}><ShieldCheck className="h-4 w-4"/>{saving ? "Saving…" : "Save reconciliation"}</button></div>
      </form></div>}

      <ConfirmPasswordModal
        open={!!transferDecision}
        title={transferDecision?.decision === "accept" ? "Confirm stock acceptance" : "Confirm transfer rejection"}
        message={transferDecision?.decision === "accept"
          ? "Confirm your password to accept this stock transfer and update your inventory."
          : "Confirm your password to reject this stock transfer and release the reserved stock."}
        confirmLabel={transferDecision?.decision === "accept" ? "Accept stock" : "Reject transfer"}
        danger={transferDecision?.decision === "reject"}
        onConfirm={decideTransfer}
        onClose={() => setTransferDecision(null)}
      />
      {review && permissions.reviewStock && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4"><form onSubmit={submitReview} className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-surface p-6 shadow-2xl"><div className="flex items-start justify-between gap-4"><div><h2 className="text-xl font-semibold text-ink">Review stock request</h2><p className="mt-1 text-sm text-ink-muted">{review.request.staffName || "Employee"} · {review.request.lines?.length || 0} items</p></div><button type="button" onClick={() => setReview(null)} className="rounded-lg p-2 hover:bg-bg"><X className="h-5 w-5"/></button></div><Field label="Decision"><select className={inputClass} value={review.decision} onChange={(e) => setReview((v) => ({ ...v, decision: e.target.value }))}><option value="approve">Approve and issue stock</option><option value="reject">Reject request</option></select></Field>{review.decision === "approve" && (review.request.lines || []).map((line, index) => <Field key={line.itemKey} label={`${line.name} · ${line.quantity} units — cost per unit (Rs.)`}><input required min="0" type="number" className={inputClass} value={review.costs[index]} onChange={(e) => setReview((v) => ({ ...v, costs: v.costs.map((x, i) => i === index ? e.target.value : x) }))}/></Field>)}<Field label="Admin note (optional)"><input className={inputClass} value={review.note} onChange={(e) => setReview((v) => ({ ...v, note: e.target.value }))}/></Field><Field label="Confirm with your admin password"><input required type="password" autoComplete="current-password" className={inputClass} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}/></Field><div className="flex justify-end gap-2"><button type="button" className={secondary} onClick={() => {setReview(null);setConfirmPassword("");}}>Cancel</button><button className={primary} disabled={saving || !confirmPassword}>{saving ? "Saving…" : "Confirm decision"}</button></div></form></div>}
    </div>
  );
}
