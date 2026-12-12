import {
  Activity, ArrowLeftRight, BarChart3, Boxes, Building2, ClipboardList, FileText, Gift, Globe2,
  KeyRound, LayoutDashboard, Megaphone, Package, Palette, Receipt, Settings, ShieldCheck,
  ShoppingBag, Store, Truck, Users, UsersRound, Wallet,
} from "lucide-react";
import { useAuth } from "../../src/auth/AuthContext";
import { human } from "../../src/auth/fieldLabels";
import "./PermissionMatrix.css";

const MODULE_META = {
  dashboard: [LayoutDashboard, "Dashboard and daily overview", "violet"],
  analytics: [BarChart3, "Core business analytics", "violet"],
  websiteAnalytics: [Globe2, "Website visits, sessions and traffic sources", "blue"],
  salesAnalytics: [BarChart3, "Orders, revenue and sales performance", "amber"],
  productAnalytics: [Package, "Product views and best-selling products", "rose"],
  customerAnalytics: [UsersRound, "Customer activity and returning customers", "blue"],
  reports: [FileText, "Exports and business reports", "slate"],
  products: [Package, "Product catalogue and product details", "violet"],
  categories: [Boxes, "Categories and catalogue structure", "violet"],
  collections: [Gift, "Collections and merchandising", "rose"],
  brands: [Palette, "Brand catalogue", "violet"],
  inventory: [Boxes, "Main website stock", "amber"],
  suppliers: [Truck, "Supplier records", "blue"],
  purchaseOrders: [Receipt, "Purchase orders and receiving", "amber"],
  orders: [ShoppingBag, "Customer orders", "violet"],
  shipping: [Truck, "Dispatch and delivery", "blue"],
  payments: [Wallet, "Payment records", "green"],
  returns: [Package, "Returns handling", "amber"],
  refunds: [Wallet, "Customer refunds", "amber"],
  customers: [Users, "Customer profiles", "blue"],
  coupons: [Gift, "Discounts and coupons", "rose"],
  campaigns: [Megaphone, "Marketing campaigns", "rose"],
  finance: [Wallet, "Accounts and financial overview", "green"],
  expenses: [Receipt, "Business expenses", "amber"],
  profit: [Wallet, "Cost and profit information", "green"],
  staff: [UsersRound, "Employee accounts and profiles", "blue"],
  roles: [ShieldCheck, "Roles and access templates", "violet"],
  permissions: [KeyRound, "Permission catalogue", "violet"],
  temporaryAccess: [KeyRound, "Temporary access rules", "violet"],
  sessions: [ShieldCheck, "Signed-in devices and sessions", "blue"],
  auditLogs: [ClipboardList, "Activity history and audit trail", "slate"],
  agentInventory: [Package, "Assigned perfumes, bags and boxes", "amber"],
  agentSales: [ShoppingBag, "Direct customer sales and agent profit", "green"],
  stockTransfers: [ArrowLeftRight, "Transfers between agents", "blue"],
  franchises: [Building2, "Your franchise and retailer network", "violet"],
  franchiseSupplies: [Store, "Franchise supply, ledger and balances", "amber"],
  teamRoom: [Users, "Internal team room and shared notes", "blue"],
  employeeAttendance: [Activity, "Employee check-in, check-out and attendance history", "blue"],
  leaveRequests: [ClipboardList, "Employee leave requests and approvals", "amber"],
  leaveBalances: [Wallet, "Annual, sick and casual leave balances", "violet"],
  workCalendar: [Activity, "Public and company holidays", "blue"],
  shiftSchedules: [Activity, "Employee shift templates and assignments", "violet"],
  employeePayroll: [Wallet, "Fixed salaries, payslips and recorded payments", "green"],
  agentCommissions: [Wallet, "Commission rules, accruals and settlements", "amber"],
  businessPeriods: [FileText, "Monthly agent operations period closing", "slate"],
  homepage: [LayoutDashboard, "Homepage content", "violet"],
  banners: [Palette, "Campaign banners", "rose"],
  pages: [ClipboardList, "Website pages and content", "violet"],
  settings: [Settings, "Store and system settings", "slate"],
  backup: [ShieldCheck, "Data backup and restore", "slate"],
};
const ACTION_LABELS = {
  view: "View", create: "Add", edit: "Edit", delete: "Delete", restore: "Restore",
  export: "Export", import: "Import", approve: "Approve", reject: "Reject",
  publish: "Publish", archive: "Archive", managePrice: "Manage price",
  manageStock: "Manage stock", manageImages: "Manage images", manageSeo: "Manage SEO",
  refund: "Refund", changeStatus: "Change status", receive: "Receive transfer",
};
const ACTIONS_BY_MODULE = {
  websiteAnalytics: ["view", "export"],
  salesAnalytics: ["view", "export"],
  productAnalytics: ["view", "export"],
  customerAnalytics: ["view", "export"],
  agentInventory: ["view", "create", "edit", "approve", "manageStock"],
  agentSales: ["view", "create", "edit", "export"],
  stockTransfers: ["view", "create", "receive", "approve", "reject"],
  franchises: ["view", "create", "edit", "delete"],
  franchiseSupplies: ["view", "create", "edit", "approve"],
  teamRoom: ["view", "create", "edit", "delete"],
  employeeAttendance: ["view", "create", "edit"],
  leaveRequests: ["view", "create", "approve"],
  leaveBalances: ["view", "edit"],
  workCalendar: ["view", "create", "edit"],
  shiftSchedules: ["view", "create", "edit"],
  employeePayroll: ["view", "create", "edit", "approve"],
  agentCommissions: ["view", "create", "edit", "approve"],
  businessPeriods: ["view", "approve"],
};
const TONES = {
  violet: "bg-[#f0ecff] text-[#7157c9]",
  blue: "bg-[#eaf2ff] text-[#3d6fb5]",
  amber: "bg-[#fff4e2] text-[#aa741e]",
  rose: "bg-[#fff0f4] text-[#bd5e82]",
  green: "bg-[#eaf6ef] text-[#287b55]",
  slate: "bg-[#eef0f4] text-[#586174]",
};

/**
 * Visual permission cards with one accessible on/off switch per action.
 * Server authorization remains authoritative; the client only controls the editor UX.
 */
export default function PermissionMatrix({ catalog, grants, roleGrants, onChange, readOnly }) {
  const { can } = useAuth();
  const forModule = (m) => grants.filter((g) => g.module === m);
  const roleForModule = (m) => (roleGrants || []).filter((g) => g.module === m);
  const roleAllowsAction = (m, action) => !Array.isArray(roleGrants) || roleForModule(m).some((g) => (g.actions || []).includes(action));
  const actionsOf = (m) => new Set(forModule(m).flatMap((g) => g.actions));
  const DEFAULT_ASSIGNED_SCOPE_MODULES = new Set([
    "agentInventory", "agentSales", "stockTransfers", "franchises", "franchiseSupplies",
    "employeeAttendance", "leaveRequests", "leaveBalances", "shiftSchedules", "agentCommissions", "teamRoom",
  ]);
  const GENERAL_SCOPE_OPTIONS = [
    ["all", "All permitted records"],
    ["createdByMe", "Created by this person"],
    ["assigned", "Assigned to this person"],
    ["cities", "Selected cities"],
    ["categories", "Selected categories"],
    ["products", "Selected products"],
    ["stores", "Selected stores"],
  ];
  const SCOPE_OPTIONS_BY_MODULE = {
    agentInventory: [["all", "All employees"], ["assigned", "This employee"]],
    agentSales: [["all", "All employees"], ["assigned", "This employee"]],
    stockTransfers: [["all", "All employees"], ["assigned", "This employee"]],
    franchises: [["all", "All employees"], ["assigned", "This employee"]],
    franchiseSupplies: [["all", "All employees"], ["assigned", "This employee"]],
    employeeAttendance: [["all", "All employees"], ["assigned", "This employee"]],
    leaveRequests: [["all", "All employees"], ["assigned", "This employee"]],
    leaveBalances: [["all", "All employees"], ["assigned", "This employee"]],
    shiftSchedules: [["all", "All employees"], ["assigned", "This employee"]],
    agentCommissions: [["all", "All employees"], ["assigned", "This employee"]],
    teamRoom: [["all", "All rooms (membership still applies)"], ["assigned", "Member rooms only"]],
    employeePayroll: [["all", "All employee payroll records"]],
    workCalendar: [["all", "All calendar records"]],
    businessPeriods: [["all", "All business periods"]],
  };
  const scopeOptionsFor = (module) => {
    const ceiling = roleForModule(module)[0]?.scope;
    if (ceiling && ceiling.kind !== "all") {
      const available = (SCOPE_OPTIONS_BY_MODULE[module] || GENERAL_SCOPE_OPTIONS).filter(([key]) => key === ceiling.kind);
      return available.length ? available : [[ceiling.kind, human(ceiling.kind)]];
    }
    return SCOPE_OPTIONS_BY_MODULE[module] || GENERAL_SCOPE_OPTIONS;
  };
  const scopeOf = (m) => {
    const ceiling = roleForModule(m)[0]?.scope;
    const current = forModule(m)[0]?.scope;
    if (ceiling && ceiling.kind !== "all") return ceiling;
    return current || ceiling || { kind: DEFAULT_ASSIGNED_SCOPE_MODULES.has(m) ? "assigned" : "all", values: [] };
  };

  const write = (m, actions, scope) => {
    const rest = grants.filter((g) => g.module !== m);
    onChange(actions.length ? [...rest, { module: m, actions, scope }] : rest);
  };
  const toggle = (m, a, on) => {
    const next = actionsOf(m);
    if (on) next.add(a); else next.delete(a);
    write(m, [...next], scopeOf(m));
  };
  const setScope = (m, kind) => {
    const ceiling = roleForModule(m)[0]?.scope;
    const safeKind = ceiling && ceiling.kind !== "all" ? ceiling.kind : kind;
    write(m, [...actionsOf(m)], { kind: safeKind, values: safeKind === kind ? [] : (ceiling?.values || []) });
  };
  const highRisk = new Set(catalog?.highRisk || []);
  const allowedActions = (m) => {
    const existing = [...actionsOf(m)];
    const base = ACTIONS_BY_MODULE[m] || ["view", "create", "edit", "delete", "export"];
    return [...new Set([...base, ...existing])].filter((a) => (catalog?.actions || []).includes(a) && roleAllowsAction(m, a));
  };
  const isChecked = (m, a) => actionsOf(m).has(a);
  const hasAny = (m) => actionsOf(m).size > 0;

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-bg/70 px-4 py-3">
        <div>
          <p className="text-sm font-semibold text-ink">Access controls</p>
          <p className="mt-1 text-xs text-ink-muted">Har feature ka access alag se on ya off karein. Changes save karne par server par bhi enforce honge.</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          <span className="h-2.5 w-2.5 rounded-full bg-[#7c66d6]" /> ON
          <span className="ml-2 h-2.5 w-2.5 rounded-full bg-[#a9a5b2]" /> OFF
        </div>
      </div>
      {(catalog?.groups || []).map((group) => (
        <section key={group.label} className="permission-matrix__section space-y-3">
          <div className="permission-matrix__section-heading border-b border-border pb-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-ink-muted">{group.label}</p>
              <p className="mt-1 text-sm text-ink-muted">Choose the exact features this role can use.</p>
            </div>
            <span className="text-xs tabular-nums text-ink-muted">{group.modules.length} areas</span>
          </div>
          <div className="permission-matrix__modules">
            {group.modules.map((m) => {
              const [Icon, description, tone] = MODULE_META[m] || [Package, "Module access and actions", "slate"];
              const actions = allowedActions(m);
              const scope = scopeOf(m);
              return (
                <article key={m} className="permission-matrix__card min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-5 shadow-sm">
                  <div className="permission-matrix__card-head">
                    <div className={`permission-matrix__icon grid shrink-0 place-items-center rounded-2xl ${TONES[tone] || TONES.slate}`}>
                      <Icon className="h-6 w-6" strokeWidth={1.8} aria-hidden="true" />
                    </div>
                    <div className="permission-matrix__card-copy">
                      <div className="permission-matrix__title-row">
                        <h4 className="permission-matrix__title text-ink">{human(m)}</h4>
                        <span className={`permission-matrix__status ${hasAny(m) ? "is-active" : "is-empty"}`}>
                          {hasAny(m) ? `${actions.filter((a) => isChecked(m,a)).length} ON` : "No access"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-5 text-ink-muted">{description}</p>
                    </div>
                  </div>
                  <div className="permission-matrix__actions">
                    {actions.map((a) => {
                      const checked = isChecked(m, a);
                      const canGrant = can(`${m}.${a}`);
                      const locked = readOnly || !canGrant;
                      const risky = highRisk.has(`${m}.${a}`);
                      return (
                        <div key={a} className={`permission-matrix__action ${checked ? "is-checked" : ""}`}>
                          <div className="permission-matrix__action-copy">
                            <p className="permission-matrix__action-label text-ink">{ACTION_LABELS[a] || human(a)}</p>
                            {risky && <p className="permission-matrix__risk">Password confirmation</p>}
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={checked}
                            aria-label={`${human(m)}: ${ACTION_LABELS[a] || human(a)}`}
                            title={locked ? "You cannot grant a permission you do not have." : undefined}
                            disabled={locked}
                            onClick={() => toggle(m, a, !checked)}
                            className={`permission-matrix__switch ${checked ? "is-on" : ""}`}
                          >
                            <span className="permission-matrix__switch-thumb" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {hasAny(m) && (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
                      <label className="text-xs font-medium text-ink-muted" htmlFor={`scope-${m}`}>Records this access applies to</label>
                      <select id={`scope-${m}`} value={scope.kind} disabled={readOnly}
                        onChange={(e) => setScope(m, e.target.value)}
                        className="max-w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-ink disabled:opacity-50">
                        {scopeOptionsFor(m).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
                      </select>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
