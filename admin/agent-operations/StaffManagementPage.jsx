import { useState } from "react";
import { useAuth } from "../../src/auth/AuthContext";
import StaffPage from "../staff/StaffPage";
import AgentOperationsPage from "./AgentOperationsPage";
import AgentProfitSettingsPage from "./AgentProfitSettingsPage";
import AgentStockRequestsPage from "./AgentStockRequestsPage";
import InfluencerRequestsPage from "../growth/InfluencerRequestsPage";

export default function StaffManagementPage() {
  const { can, user } = useAuth();
  const [active, setActive] = useState("people");
  const isManagement = user?.role?.isUnrestricted === true
    || ["owner", "admin", "manager"].includes(String(user?.role?.key || "").toLowerCase())
    || ["staff.edit", "roles.edit", "agentInventory.approve", "agentInventory.manageStock", "agentSales.edit", "agentCommissions.edit", "franchises.view"].some((permission) => can(permission));

  // Ordinary staff accounts use the same simple self-service workspace from this single menu entry.
  if (!isManagement) return <AgentOperationsPage />;

  const tabs = [
    { id: "people", label: "Staff & Roles", visible: can("staff.view") || can("staff.edit") || can("roles.view") || can("roles.edit") || can("auditLogs.view"), content: <StaffPage /> },
    { id: "operations", label: "Employee Operations", visible: can("dashboard.view") || can("agentInventory.view") || can("agentInventory.approve") || can("agentInventory.manageStock") || can("agentSales.view") || can("stockTransfers.view") || can("franchises.view") || can("employeePayroll.view") || can("employeeAttendance.view"), content: <AgentOperationsPage forceAdminView /> },
    { id: "profit", label: "Profit Settings", visible: can("agentCommissions.edit"), content: <AgentProfitSettingsPage /> },
    { id: "stock", label: "Stock Requests", visible: can("agentInventory.approve"), content: <AgentStockRequestsPage /> },
    { id: "influencers", label: "Influencer Requests", visible: can("referrals.view"), content: <InfluencerRequestsPage /> },
  ].filter((tab) => tab.visible);

  const current = tabs.find((tab) => tab.id === active) || tabs[0];
  if (!current) return <p className="text-sm text-ink-muted">Your role doesn't include staff management.</p>;

  return (
    <div className="space-y-5">
      <header>
        <p className="text-[10px] font-semibold uppercase tracking-[.2em] text-amber-700">AFSANA · Operations</p>
        <h1 className="mt-1 font-display text-2xl text-ink">Staff Management</h1>
        <p className="mt-1 text-sm text-ink-muted">Staff, employee operations, profit rules and approvals in one place.</p>
      </header>
      <div className="flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface-muted p-1" role="tablist" aria-label="Staff Management sections">
        {tabs.map((tab) => (
          <button key={tab.id} type="button" role="tab" aria-selected={current.id === tab.id} onClick={() => setActive(tab.id)}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${current.id === tab.id ? "bg-surface text-ink shadow-sm" : "text-ink-muted hover:text-ink"}`}>{tab.label}</button>
        ))}
      </div>
      <section role="tabpanel" className="min-w-0">{current.content}</section>
    </div>
  );
}
