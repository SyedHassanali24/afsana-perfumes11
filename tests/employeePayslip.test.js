const test = require("node:test");
const assert = require("node:assert/strict");

test("employee salary slip includes salary breakdown, balance, payments and AFSANA branding", async () => {
  const { renderEmployeePayslip } = await import("../admin/agent-operations/employeePayslip.js");
  const html = renderEmployeePayslip({
    staffId: "staff-1", staffName: "Afsana Staff", jobTitle: "Sales Associate",
    monthlySalary: 35000, monthlyAllowance: 5000, additions: 2500,
    deductions: 2500, gross: 42500, netPay: 40000, paidAmount: 12000,
    balance: 28000, paymentStatus: "Partially Paid", adjustmentNote: "Overtime approved",
  }, "2026-10", "Partially Paid", [{
    paymentNumber: "EPP000001", paidAt: "2026-10-10T09:00:00.000Z",
    method: "Cash", reference: "CASH-001", amount: 12000,
  }]);
  for (const value of [
    "AFSANA", "THE ART OF SCENT", "Employee Salary Slip", "October 2026",
    "Sales Associate", "Fixed monthly salary", "Monthly allowance",
    "Additional earnings", "Total deductions", "Net salary payable", "Paid to date",
    "Remaining balance", "EPP000001", "CASH-001", "Overtime approved",
    "Print / Save as PDF",
  ]) assert.ok(html.includes(value), `expected payslip to include ${value}`);
  assert.ok(html.includes("PKR 40,000.00"));
  assert.ok(html.includes("PKR 28,000.00"));
});

test("employee salary slip escapes untrusted employee names and payment references", async () => {
  const { renderEmployeePayslip } = await import("../admin/agent-operations/employeePayslip.js");
  const html = renderEmployeePayslip({
    staffId: "staff-2", staffName: '<script>alert("x")</script>',
    monthlySalary: 1000, gross: 1000, netPay: 1000, paidAmount: 0, balance: 1000,
  }, "2026-11", "Approved", [{
    paymentNumber: "EPP000002", paidAt: "2026-11-10T00:00:00.000Z",
    method: "Bank Transfer", reference: '<img src=x onerror=alert(1)>', amount: 0.5,
  }]);
  assert.ok(!html.includes('<script>alert("x")</script>'));
  assert.ok(!html.includes('<img src=x onerror=alert(1)>'));
  assert.ok(html.includes("&lt;script&gt;"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
});

test("draft employee salary slip is clearly marked as not approved", async () => {
  const { renderEmployeePayslip } = await import("../admin/agent-operations/employeePayslip.js");
  const html = renderEmployeePayslip({
    staffId: "staff-3", staffName: "Draft Employee",
    monthlySalary: 25000, gross: 25000, netPay: 25000,
  }, "2026-12", "Draft", []);
  assert.ok(html.includes("DRAFT — NOT APPROVED"));
});

test("employee salary slip rejects missing identity and invalid payroll month", async () => {
  const { renderEmployeePayslip } = await import("../admin/agent-operations/employeePayslip.js");
  assert.throws(() => renderEmployeePayslip({}, "2026-10", "Approved"), /valid employee and payroll period/);
  assert.throws(() => renderEmployeePayslip({
    staffId: "staff-1", staffName: "Employee",
  }, "2026-13", "Approved"), /valid employee and payroll period/);
});
