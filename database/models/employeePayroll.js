const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const employeeSalaryRuleSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  monthlySalary: { type: Number, min: 0, max: 100000000, required: true },
  monthlyAllowance: { type: Number, min: 0, max: 100000000, default: 0 },
  effectiveFrom: { type: Date, required: true, index: true },
  effectiveTo: { type: Date, default: null, index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
employeeSalaryRuleSchema.index({ storeId: 1, staffId: 1, effectiveFrom: -1 });
employeeSalaryRuleSchema.index({ storeId: 1, staffId: 1, effectiveFrom: 1 }, { unique: true });
storeScoped(employeeSalaryRuleSchema);

const payrollItemSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true },
  staffName: { type: String, required: true, trim: true, maxlength: 120 },
  jobTitle: { type: String, trim: true, maxlength: 120, default: '' },
  salaryRuleId: { type: ObjectId, ref: 'EmployeeSalaryRule', required: true },
  monthlySalary: { type: Number, min: 0, required: true },
  monthlyAllowance: { type: Number, min: 0, default: 0 },
  additions: { type: Number, min: 0, default: 0 },
  unpaidLeaveDays: { type: Number, min: 0, max: 31, default: 0 },
  unpaidLeaveDeduction: { type: Number, min: 0, default: 0 },
  otherDeductions: { type: Number, min: 0, default: 0 },
  deductions: { type: Number, min: 0, default: 0 },
  gross: { type: Number, min: 0, required: true },
  netPay: { type: Number, min: 0, required: true },
  paidAmount: { type: Number, min: 0, default: 0 },
  paymentStatus: { type: String, enum: ['Pending', 'Partially Paid', 'Paid'], default: 'Pending' },
  adjustmentNote: { type: String, trim: true, maxlength: 500, default: '' },
}, { _id: false });

const employeePayrollRunSchema = new Schema({
  period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  status: { type: String, enum: ['Draft', 'Approved', 'Partially Paid', 'Paid'], default: 'Draft', required: true, index: true },
  items: { type: [payrollItemSchema], required: true, validate: (rows) => Array.isArray(rows) && rows.length > 0 },
  employeeCount: { type: Number, min: 1, required: true },
  grossTotal: { type: Number, min: 0, required: true },
  deductionTotal: { type: Number, min: 0, required: true },
  netTotal: { type: Number, min: 0, required: true },
  paidTotal: { type: Number, min: 0, default: 0 },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  approvedBy: { type: ObjectId, ref: 'User' },
  approvedAt: Date,
}, { timestamps: true });
employeePayrollRunSchema.index({ storeId: 1, period: 1 }, { unique: true });
employeePayrollRunSchema.index({ storeId: 1, status: 1, createdAt: -1 });
storeScoped(employeePayrollRunSchema);

const employeePayrollPaymentSchema = new Schema({
  paymentNumber: { type: String, required: true, unique: true },
  runId: { type: ObjectId, ref: 'EmployeePayrollRun', required: true, index: true },
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  period: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
  amount: { type: Number, min: 0.01, required: true },
  method: { type: String, enum: ['Cash', 'Bank Transfer', 'Other'], required: true, default: 'Bank Transfer' },
  reference: { type: String, trim: true, maxlength: 100, default: '' },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  paidBy: { type: ObjectId, ref: 'User', required: true },
  paidAt: { type: Date, required: true, default: Date.now },
}, { timestamps: true });
employeePayrollPaymentSchema.index({ storeId: 1, runId: 1, staffId: 1, paidAt: -1 });
storeScoped(employeePayrollPaymentSchema);

module.exports = {
  EmployeeSalaryRule: model('EmployeeSalaryRule', employeeSalaryRuleSchema),
  EmployeePayrollRun: model('EmployeePayrollRun', employeePayrollRunSchema),
  EmployeePayrollPayment: model('EmployeePayrollPayment', employeePayrollPaymentSchema),
};
