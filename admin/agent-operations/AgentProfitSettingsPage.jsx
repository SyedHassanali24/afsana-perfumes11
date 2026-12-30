import { useCallback, useEffect, useMemo, useState } from "react";
import { LockKeyhole, Save, RefreshCw, Info } from "lucide-react";
import ConfirmPasswordModal from "../components/ConfirmPasswordModal";
import { employeeOpsApi, agentProductProfitApi } from "../../src/services";

const field = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-100";
const money = (v) => "PKR " + Number(v || 0).toLocaleString("en-PK", { maximumFractionDigits: 2 });

export default function AgentProfitSettingsPage() {
  const [catalog, setCatalog] = useState({ products: [], packaging: [] });
  const [stock, setStock] = useState([]);
  const [defaults, setDefaults] = useState({ bottle: "", tester: "" });
  const [overrides, setOverrides] = useState({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [rules, products, stockRows] = await Promise.all([
        agentProductProfitApi.get(),
        employeeOpsApi.catalog(),
        employeeOpsApi.stock({ limit: 500 }).catch(() => ({ stock: [] })),
      ]);
      setCatalog(products);
      setStock(stockRows.stock || []);
      setDefaults({
        bottle: rules.defaultBottleProfit == null ? "" : String(rules.defaultBottleProfit),
        tester: rules.defaultTesterBoxProfit == null ? "" : String(rules.defaultTesterBoxProfit),
      });
      setOverrides(Object.fromEntries((rules.overrides || []).map((row) => [row.itemKey, String(row.unitProfit)])));
    } catch (err) { setError(err.message || "Profit settings could not be loaded."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const items = useMemo(() => {
    const map = new Map();
    for (const row of catalog.products || []) map.set(row.itemKey, { itemKey: row.itemKey, name: row.name + (row.size ? " · " + row.size : ""), kind: "product" });
    for (const row of [...(catalog.packaging || []), ...stock]) {
      if (["testerbox", "other", "bag", "box", "accessory"].includes(row.kind)) map.set(row.itemKey, { itemKey: row.itemKey, name: row.name, kind: row.kind });
    }
    return [...map.values()].sort((a,b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
  }, [catalog, stock]);

  const save = async (password) => {
    setSaving(true); setError(""); setNotice("");
    try {
      const cleanOverrides = items
        .filter((item) => overrides[item.itemKey] !== undefined && overrides[item.itemKey] !== "")
        .map((item) => ({
          itemKey: item.itemKey, kind: item.kind, label: item.name,
          unitProfit: Number(overrides[item.itemKey]),
        }));
      await agentProductProfitApi.save({
        defaultBottleProfit: Number(defaults.bottle),
        defaultTesterBoxProfit: Number(defaults.tester),
        overrides: cleanOverrides,
        confirmPassword: password,
      });
      setConfirmOpen(false);
      setNotice("Profit settings saved. They apply to new sales from now on; previous sale records remain unchanged.");
      await refresh();
    } catch (err) { setError(err.message || "Profit settings could not be saved."); }
    finally { setSaving(false); }
  };

  return <div className="mx-auto max-w-5xl space-y-5">
    <header className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-amber-700">AFSANA · Staff operations</p><h1 className="mt-1 text-2xl font-semibold text-slate-900">Staff Profit Settings</h1><p className="mt-1 text-sm text-slate-500">Set the profit amount used in each staff member's offline sales overview.</p></div>
      <button className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700" onClick={refresh} disabled={loading}><RefreshCw className="h-4 w-4"/> Refresh</button>
    </header>
    {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
    {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold text-slate-900">Default profit · One-click for all</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500">These amounts apply to every bottle or Tester Box unless you set a different amount for a particular item below.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">Profit per perfume bottle (PKR)<input className={field + " mt-1.5"} type="number" min="0" step="0.01" value={defaults.bottle} onChange={(e) => setDefaults((v) => ({ ...v, bottle: e.target.value }))} placeholder="Enter default bottle profit"/></label>
        <label className="text-sm font-medium text-slate-700">Profit per Tester Box (PKR)<input className={field + " mt-1.5"} type="number" min="0" step="0.01" value={defaults.tester} onChange={(e) => setDefaults((v) => ({ ...v, tester: e.target.value }))} placeholder="Enter default Tester Box profit"/></label>
      </div>
    </section>
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 className="font-semibold text-slate-900">Individual product profit</h2>
      <p className="mb-4 mt-1 text-sm text-slate-500">Enter a value only where a specific size, bottle or extra product needs a different profit. Leave it blank to use the default above.</p>
      {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading products…</p> : items.length ? <div className="divide-y divide-slate-100">
        {items.map((item) => <div key={item.itemKey} className="grid gap-2 py-3 sm:grid-cols-[1fr_220px] sm:items-center">
          <div><p className="text-sm font-medium text-slate-800">{item.name}</p><p className="text-xs capitalize text-slate-500">{item.kind === "product" ? "Perfume bottle / size" : item.kind}</p></div>
          <label className="text-xs font-medium text-slate-500">Profit per item (PKR)<input className={field + " mt-1"} type="number" min="0" step="0.01" value={overrides[item.itemKey] ?? ""} placeholder="Use default" onChange={(e) => setOverrides((v) => ({ ...v, [item.itemKey]: e.target.value }))}/></label>
        </div>)}
      </div> : <p className="py-6 text-center text-sm text-slate-500">No catalogue items found.</p>}
    </section>
    <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-start">
      <Info className="mt-0.5 h-5 w-5 shrink-0 text-amber-800"/>
      <p className="text-sm text-amber-950">Profit is saved as a snapshot when a staff sale is recorded. Updating these settings will not rewrite old sales. If a sold item has no matching individual or default rate, its profit total will be marked incomplete in the staff dashboard instead of showing a false zero.</p>
    </div>
    <div className="flex justify-end"><button className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50" onClick={() => setConfirmOpen(true)} disabled={loading || saving || defaults.bottle === "" || defaults.tester === ""}><Save className="h-4 w-4"/> Save profit settings</button></div>
    {confirmOpen && <ConfirmPasswordModal open={confirmOpen} title="Confirm profit settings" message="Enter your password to update staff profit settings." confirmLabel="Save settings" onClose={() => setConfirmOpen(false)} onConfirm={save}/>}
  </div>;
}
