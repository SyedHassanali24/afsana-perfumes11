import "./staff-self-service.css";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../src/auth/AuthContext";
import { employeeOpsApi, growthApi } from "../../src/services";
import { Copy, RefreshCw, Package, ShoppingBag, Wallet, Percent, Plus, Minus, ArrowUpRight } from "lucide-react";

const money = (value) => "PKR " + Number(value || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 });
const day = (value) => value ? new Date(value).toLocaleDateString("en-PK", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50";
const card = "rounded-2xl border border-slate-200 bg-white p-4 shadow-sm";

function Metric({ icon: Icon, label, value, hint }) {
  return <section className={card}>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-500">{label}</p>
        <p className="mt-2 break-words text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
        {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      </div>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-800"><Icon className="h-5 w-5"/></span>
    </div>
  </section>;
}

export default function StaffSelfServiceDashboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState("overview");
  const [overview, setOverview] = useState(null);
  const [catalog, setCatalog] = useState({ products: [], packaging: [] });
  const [partner, setPartner] = useState(null);
  const [influencerRequests, setInfluencerRequests] = useState([]);
  const [influencer, setInfluencer] = useState({ name: "", code: "", platform: "instagram", handle: "", profileUrl: "", discountValue: "10", commissionValue: "10", note: "" });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [counts, setCounts] = useState({});
  const [other, setOther] = useState({ name: "", quantity: "1", note: "" });
  const [sale, setSale] = useState({
    customerName: "", phone: "", email: "", saleType: "product", dealName: "",
    lines: [{ itemKey: "", quantity: "1", unitPrice: "" }], amountReceived: "",
  });

  const flash = (message) => { setNotice(message); window.setTimeout(() => setNotice(""), 3500); };
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    const [me, products, referral, ownRequests] = await Promise.allSettled([
      employeeOpsApi.myOverview(), employeeOpsApi.myCatalog(), growthApi.me(), growthApi.myRequests(),
    ]);
    if (me.status === "fulfilled") {
      setOverview(me.value);
      setCounts(Object.fromEntries((me.value.stock || []).map((item) => [item.itemKey, String(item.quantity || 0)])));
    } else setError(me.reason?.message || "Your staff overview could not be loaded.");
    if (products.status === "fulfilled") setCatalog(products.value);
    if (referral.status === "fulfilled") setPartner(referral.value.partner || null);
    if (ownRequests.status === "fulfilled") setInfluencerRequests(ownRequests.value.requests || []);
    setLoading(false);
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const stock = overview?.stock || [];
  const productOptions = useMemo(() => [
    ...(catalog.products || []).map((item) => ({ ...item, label: item.name + (item.size ? " · " + item.size : "") })),
    ...(catalog.packaging || []),
    ...stock.filter((item) => ![...(catalog.products || []), ...(catalog.packaging || [])].some((x) => x.itemKey === item.itemKey))
      .map((item) => ({ ...item, label: item.name })),
  ].filter((item) => stock.some((s) => s.itemKey === item.itemKey && s.available > 0)), [catalog, stock]);

  const updateCount = async (item) => {
    const next = Number(counts[item.itemKey]);
    if (!Number.isInteger(next) || next < 0) { setError("Stock quantity must be a whole number zero or higher."); return; }
    setSaving(true); setError("");
    try {
      await employeeOpsApi.updateMyStock({ itemKey: item.itemKey, countedQuantity: next, note: "Staff dashboard stock count" });
      flash("Your stock count has been updated.");
      await refresh();
    } catch (err) { setError(err.message || "Stock update failed."); }
    finally { setSaving(false); }
  };

  const requestOther = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      await employeeOpsApi.createStockRequest({
        lines: [{ kind: "other", name: other.name.trim(), quantity: Number(other.quantity) }],
        requestNote: other.note.trim() || "Extra / other product requested by staff.",
      });
      setOther({ name: "", quantity: "1", note: "" });
      flash("Other item request sent to Admin for approval.");
    } catch (err) { setError(err.message || "Could not submit the item request."); }
    finally { setSaving(false); }
  };

  const setLine = (index, key, value) => setSale((old) => ({
    ...old, lines: old.lines.map((line, i) => i === index ? { ...line, [key]: value } : line),
  }));
  const addLine = () => setSale((old) => ({ ...old, lines: [...old.lines, { itemKey: "", quantity: "1", unitPrice: "" }] }));
  const removeLine = (index) => setSale((old) => ({ ...old, lines: old.lines.filter((_, i) => i !== index) }));

  const submitSale = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const lines = sale.lines.map((line) => ({
        itemKey: line.itemKey, quantity: Number(line.quantity), unitPrice: Number(line.unitPrice),
      }));
      const result = await employeeOpsApi.createSale({
        customer: { name: sale.customerName.trim(), phone: sale.phone.trim(), ...(sale.email.trim() ? { email: sale.email.trim().toLowerCase() } : {}) },
        saleType: sale.saleType, ...(sale.saleType === "deal" ? { dealName: sale.dealName.trim() } : {}),
        lines, ...(sale.amountReceived !== "" ? { amountReceived: Number(sale.amountReceived) } : {}),
      });
      setSale({ customerName: "", phone: "", email: "", saleType: "product", dealName: "", lines: [{ itemKey: "", quantity: "1", unitPrice: "" }], amountReceived: "" });
      flash("Offline sale saved. Inventory and overview have been updated.");
      setTab("overview");
      await refresh();
      if (result?.sale?.staffProfitConfigured === false) setNotice("Sale saved. Ask Admin to configure profit for one or more sold items.");
    } catch (err) { setError(err.message || "Sale could not be saved."); }
    finally { setSaving(false); }
  };


  const submitInfluencerRequest = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try {
      await growthApi.createRequest({
        influencerName: influencer.name.trim(), code: influencer.code.trim().toUpperCase(),
        platform: influencer.platform, handle: influencer.handle.trim(),
        profileUrl: influencer.profileUrl.trim(), discountType: "percentage",
        discountValue: Number(influencer.discountValue), commissionType: "percentage",
        commissionValue: Number(influencer.commissionValue), note: influencer.note.trim(),
      });
      setInfluencer({ name: "", code: "", platform: "instagram", handle: "", profileUrl: "", discountValue: "10", commissionValue: "10", note: "" });
      flash("Influencer request sent. The code will work only after Admin approval.");
      await refresh();
    } catch (err) { setError(err.message || "Influencer request could not be sent."); }
    finally { setSaving(false); }
  };

  const referralCode = partner?.code || "";
  const referralLink = partner?.referralUrl || partner?.link || (referralCode ? "https://afsanaperfumes.store/?ref=" + encodeURIComponent(referralCode) : "");
  const copyReferral = async () => {
    try { await navigator.clipboard.writeText(referralLink); flash("Your referral link has been copied."); }
    catch { setError("Clipboard is not available in this browser."); }
  };

  const tabs = [
    ["overview", "Overview"], ["inventory", "My Inventory"], ["sale", "Add Offline Sale"], ["referral", "My Referral"],
  ];
  if (loading && !overview) return <div className="afsana-staff-self-service space-y-4"><div className="h-8 w-56 animate-pulse rounded bg-slate-100"/><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0,1,2,3].map((n) => <div key={n} className="h-28 animate-pulse rounded-2xl bg-slate-100"/>)}</div></div>;

  return <div className="afsana-staff-self-service mx-auto max-w-6xl space-y-5">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-700">AFSANA · Staff workspace</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">My Dashboard</h1><p className="mt-1 text-sm text-slate-500">Welcome{user?.name ? ", " + user.name : ""}. Your stock, offline sales and performance.</p></div>
      <button className={button + " border border-slate-200 bg-white text-slate-700"} onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4"/> Refresh</button>
    </header>

    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}<button className="ml-3 underline" onClick={() => setError("")}>Dismiss</button></div>}

    <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-slate-50 p-1" aria-label="Staff dashboard sections">
      {tabs.map(([key, label]) => <button key={key} onClick={() => setTab(key)} className={"whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold " + (tab === key ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900")}>{label}</button>)}
    </nav>

    {tab === "overview" && <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={ShoppingBag} label="Sales this month" value={overview?.overview?.sales || 0} hint={(overview?.overview?.units || 0) + " items sold"}/>
        <Metric icon={Wallet} label="Sales amount" value={money(overview?.overview?.revenue)} hint="Recorded offline sales"/>
        <Metric icon={Package} label="Configured profit" value={overview?.overview?.profitComplete ? money(overview?.overview?.staffProfit) : money(overview?.overview?.staffProfit) + " + pending"} hint="Based on Admin's per-item settings"/>
        <Metric icon={Percent} label="Profit percentage" value={overview?.overview?.profitComplete ? Number(overview?.overview?.profitPercent || 0).toFixed(2) + "%" : "Incomplete"} hint="Configured profit ÷ sales amount"/>
      </div>
      {overview?.overview?.profitComplete === false && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Admin has not set profit for every item sold yet. Your sales are saved; the profit total becomes complete when those item rates are configured.</p>}
      <section className={card}>
        <div className="mb-3 flex items-center justify-between gap-3"><h2 className="font-semibold text-slate-900">My Current Stock</h2><button className="text-sm font-semibold text-amber-800" onClick={() => setTab("inventory")}>Manage stock</button></div>
        {stock.length ? <div className="divide-y divide-slate-100">{stock.slice(0,6).map((item) => <div key={item.itemKey} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800">{item.name}</p><p className="text-xs text-slate-500">{item.kind === "product" ? "Perfume" : item.kind}</p></div><p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{item.available} available</p></div>)}</div> : <p className="py-6 text-center text-sm text-slate-500">No stock has been assigned yet.</p>}
      </section>
      <section className={card}>
        <h2 className="mb-3 font-semibold text-slate-900">Recent Offline Sales</h2>
        {(overview?.recentSales || []).length ? <div className="space-y-3">{overview.recentSales.map((row) => <div key={row.id} className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center"><div><p className="text-sm font-semibold text-slate-800">{row.saleNumber} · {row.saleType === "deal" ? row.dealName || "Deal" : "Product sale"}</p><p className="text-xs text-slate-500">{day(row.soldAt)} · {(row.lines || []).map((line) => line.name + " × " + line.quantity).join(", ")}</p></div><div className="sm:text-right"><p className="text-sm font-semibold text-slate-900">{money(row.revenue)}</p><p className="text-xs text-slate-500">{row.staffProfitConfigured ? "Profit " + money(row.staffProfit) + " · " + Number(row.staffMargin || 0).toFixed(2) + "%" : "Profit rate not configured"}</p></div></div>)}</div> : <p className="py-6 text-center text-sm text-slate-500">No offline sales have been recorded this month.</p>}
      </section>
    </>}

    {tab === "inventory" && <div className="space-y-4">
      <section className={card}>
        <h2 className="mb-1 font-semibold text-slate-900">My Inventory</h2><p className="mb-4 text-sm text-slate-500">Update the actual quantity you have. Every change is recorded in the stock history.</p>
        {stock.length ? <div className="divide-y divide-slate-100">{stock.map((item) => <div key={item.itemKey} className="grid gap-3 py-4 sm:grid-cols-[1fr_auto_auto] sm:items-center">
          <div className="min-w-0"><p className="font-medium text-slate-900">{item.name}</p><p className="text-xs text-slate-500">{item.kind} · {item.available} available{item.reserved ? " · " + item.reserved + " reserved" : ""}</p></div>
          <div className="flex items-center gap-2"><button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200" onClick={() => setCounts((old) => ({ ...old, [item.itemKey]: String(Math.max(0, Number(old[item.itemKey] || 0) - 1)) }))}><Minus className="h-4 w-4"/></button><input className={field + " w-20 text-center tabular-nums"} type="number" min={item.reserved || 0} value={counts[item.itemKey] ?? String(item.quantity)} onChange={(e) => setCounts((old) => ({ ...old, [item.itemKey]: e.target.value }))}/><button type="button" className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200" onClick={() => setCounts((old) => ({ ...old, [item.itemKey]: String(Number(old[item.itemKey] || 0) + 1) }))}><Plus className="h-4 w-4"/></button></div>
          <button className={button + " bg-slate-900 text-white"} disabled={saving} onClick={() => updateCount(item)}>Save quantity</button>
        </div>)}</div> : <p className="py-6 text-center text-sm text-slate-500">No stock assigned. Ask Admin to issue stock to your account.</p>}
      </section>
      <section className={card}>
        <h2 className="font-semibold text-slate-900">Other / Extra Product</h2><p className="mt-1 mb-4 text-sm text-slate-500">For an item not shown in the list, write its name and request it. It appears in your stock after Admin approves and issues it.</p>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={requestOther}>
          <label className="text-xs font-medium text-slate-600">Item name<input className={field + " mt-1.5"} required maxLength={160} placeholder="Write product name" value={other.name} onChange={(e) => setOther((v) => ({ ...v, name: e.target.value }))}/></label>
          <label className="text-xs font-medium text-slate-600">Quantity<input className={field + " mt-1.5"} required type="number" min="1" max="10000" value={other.quantity} onChange={(e) => setOther((v) => ({ ...v, quantity: e.target.value }))}/></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Note (optional)<input className={field + " mt-1.5"} maxLength={500} placeholder="Any detail for Admin" value={other.note} onChange={(e) => setOther((v) => ({ ...v, note: e.target.value }))}/></label>
          <div className="sm:col-span-2"><button className={button + " bg-amber-700 text-white"} disabled={saving || !other.name.trim()}><Plus className="h-4 w-4"/> Send Other item request</button></div>
        </form>
      </section>
    </div>}

    {tab === "sale" && <section className={card}>
      <h2 className="font-semibold text-slate-900">Add Offline Sale</h2><p className="mb-4 mt-1 text-sm text-slate-500">Choose items from your assigned stock. A saved sale automatically reduces your stock and updates your overview.</p>
      <form className="space-y-4" onSubmit={submitSale}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600">Customer name<input className={field + " mt-1.5"} required minLength={2} maxLength={100} value={sale.customerName} onChange={(e) => setSale((v) => ({ ...v, customerName: e.target.value }))} placeholder="Customer name"/></label>
          <label className="text-xs font-medium text-slate-600">Customer phone<input className={field + " mt-1.5"} required type="tel" inputMode="tel" autoComplete="tel" minLength={10} maxLength={15} value={sale.phone} onChange={(e) => setSale((v) => ({ ...v, phone: e.target.value }))} placeholder="03xx-xxxxxxx"/></label>
          <label className="text-xs font-medium text-slate-600">Customer email (optional)<input className={field + " mt-1.5"} type="email" autoComplete="email" maxLength={254} value={sale.email} onChange={(e) => setSale((v) => ({ ...v, email: e.target.value }))} placeholder="customer@example.com"/></label>
          <label className="text-xs font-medium text-slate-600">Sale type<select className={field + " mt-1.5"} value={sale.saleType} onChange={(e) => setSale((v) => ({ ...v, saleType: e.target.value }))}><option value="product">Normal product sale</option><option value="deal">Deal / bundle sale</option></select></label>
          {sale.saleType === "deal" && <label className="text-xs font-medium text-slate-600">Deal name<input className={field + " mt-1.5"} required value={sale.dealName} onChange={(e) => setSale((v) => ({ ...v, dealName: e.target.value }))} placeholder="Select or write deal name"/></label>}
        </div>
        <div className="space-y-3">
          {sale.lines.map((line, index) => <div key={index} className="grid gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-[1.5fr_.6fr_.8fr_auto] sm:items-end">
            <label className="text-xs font-medium text-slate-600">Product<select className={field + " mt-1.5"} required value={line.itemKey} onChange={(e) => {
              const option = productOptions.find((x) => x.itemKey === e.target.value);
              setLine(index, "itemKey", e.target.value);
              if (option?.price) setLine(index, "unitPrice", String(option.price));
            }}><option value="">Select from my stock</option>{productOptions.map((item) => <option key={item.itemKey} value={item.itemKey}>{item.label}</option>)}</select></label>
            <label className="text-xs font-medium text-slate-600">Qty<input className={field + " mt-1.5"} required type="number" min="1" max="10000" value={line.quantity} onChange={(e) => setLine(index, "quantity", e.target.value)}/></label>
            <label className="text-xs font-medium text-slate-600">Unit sale price<input className={field + " mt-1.5"} required type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLine(index, "unitPrice", e.target.value)} placeholder="PKR"/></label>
            <button type="button" className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-500 disabled:opacity-30" disabled={sale.lines.length === 1} onClick={() => removeLine(index)} aria-label="Remove line"><Minus className="h-4 w-4"/></button>
          </div>)}
          <button type="button" className={button + " border border-slate-200 text-slate-700"} onClick={addLine}><Plus className="h-4 w-4"/> Add another item</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600">Amount received (optional)<input className={field + " mt-1.5"} type="number" min="0" step="0.01" value={sale.amountReceived} onChange={(e) => setSale((v) => ({ ...v, amountReceived: e.target.value }))} placeholder="Leave blank if fully paid"/></label>
          <p className="self-end text-xs text-slate-500">Leave amount received blank to record the full sale amount as received.</p>
        </div>
        <button className={button + " bg-slate-900 text-white"} disabled={saving || !productOptions.length}>{saving ? "Saving…" : "Save offline sale"}</button>
      </form>
    </section>}

    {tab === "referral" && <section className={card}>
      <h2 className="font-semibold text-slate-900">My Coupon & Referral</h2><p className="mt-1 text-sm text-slate-500">This is your personal staff referral code and link.</p>
      {referralCode ? <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-amber-900">My code</p><p className="mt-1 text-2xl font-bold tracking-wider text-slate-900">{referralCode}</p>
        {referralLink && <><p className="mt-3 break-all text-sm text-slate-700">{referralLink}</p><button className={button + " mt-3 bg-slate-900 text-white"} onClick={copyReferral}><Copy className="h-4 w-4"/> Copy my link</button></>}
      </div> : <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">Your referral code is not available for this staff account. Ask Admin to check your staff profile.</p>}
      <a className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-amber-800" href="/admin/growth">Open referral performance <ArrowUpRight className="h-4 w-4"/></a>
      <div className="mt-6 border-t border-slate-100 pt-5">
        <h3 className="font-semibold text-slate-900">Request an Influencer Code</h3>
        <p className="mt-1 text-sm text-slate-500">Add the influencer you contacted. Admin will verify and approve before the promo code becomes active.</p>
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={submitInfluencerRequest}>
          <label className="text-xs font-medium text-slate-600">Influencer name<input className={field + " mt-1.5"} required minLength={2} value={influencer.name} onChange={(e) => setInfluencer((v) => ({ ...v, name: e.target.value }))}/></label>
          <label className="text-xs font-medium text-slate-600">Requested promo code<input className={field + " mt-1.5"} required minLength={3} maxLength={30} value={influencer.code} onChange={(e) => setInfluencer((v) => ({ ...v, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, "") }))} placeholder="AFSNAME"/></label>
          <label className="text-xs font-medium text-slate-600">Platform<select className={field + " mt-1.5"} value={influencer.platform} onChange={(e) => setInfluencer((v) => ({ ...v, platform: e.target.value }))}><option value="instagram">Instagram</option><option value="tiktok">TikTok</option><option value="youtube">YouTube</option><option value="facebook">Facebook</option><option value="other">Other</option></select></label>
          <label className="text-xs font-medium text-slate-600">Username / handle<input className={field + " mt-1.5"} value={influencer.handle} onChange={(e) => setInfluencer((v) => ({ ...v, handle: e.target.value }))} placeholder="@username"/></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Profile link<input className={field + " mt-1.5"} required type="url" value={influencer.profileUrl} onChange={(e) => setInfluencer((v) => ({ ...v, profileUrl: e.target.value }))} placeholder="https://instagram.com/..."/></label>
          <label className="text-xs font-medium text-slate-600">Proposed customer discount (%)<input className={field + " mt-1.5"} required type="number" min="1" max="100" value={influencer.discountValue} onChange={(e) => setInfluencer((v) => ({ ...v, discountValue: e.target.value }))}/></label>
          <label className="text-xs font-medium text-slate-600">Proposed commission (%)<input className={field + " mt-1.5"} required type="number" min="0" max="100" value={influencer.commissionValue} onChange={(e) => setInfluencer((v) => ({ ...v, commissionValue: e.target.value }))}/></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Note (optional)<textarea className={field + " mt-1.5"} rows={2} maxLength={500} value={influencer.note} onChange={(e) => setInfluencer((v) => ({ ...v, note: e.target.value }))} placeholder="What did you discuss with the influencer?"/></label>
          <div className="sm:col-span-2"><button className={button + " bg-amber-700 text-white"} disabled={saving}>Send for Admin approval</button></div>
        </form>
        <div className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">My Influencer Requests</h3>
          {influencerRequests.length ? <div className="space-y-2">{influencerRequests.map((row) => <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3"><div><p className="text-sm font-medium text-slate-800">{row.influencerName} · {row.code}</p><p className="text-xs text-slate-500">{day(row.createdAt)}{row.reviewNote ? " · " + row.reviewNote : ""}</p></div><span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + (row.status === "Approved" ? "bg-emerald-50 text-emerald-700" : row.status === "Rejected" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800")}>{row.status}</span></div>)}</div> : <p className="text-sm text-slate-500">No requests submitted yet.</p>}
        </div>
      </div>
    </section>}
  </div>;
}
