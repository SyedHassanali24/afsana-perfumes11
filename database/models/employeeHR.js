const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const employeeLeaveBalanceSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  year: { type: Number, min: 2000, max: 2200, required: true },
  leaveType: { type: String, enum: ['Annual', 'Sick', 'Casual'], required: true },
  entitlementDays: { type: Number, min: 0, max: 366, required: true },
  adjustmentDays: { type: Number, min: -366, max: 366, default: 0 },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
employeeLeaveBalanceSchema.index({ storeId: 1, staffId: 1, year: 1, leaveType: 1 }, { unique: true });
storeScoped(employeeLeaveBalanceSchema);

const employeeHolidaySchema = new Schema({
  date: { type: Date, required: true, index: true },
  name: { type: String, trim: true, required: true, maxlength: 120 },
  kind: { type: String, enum: ['Public', 'Company', 'Optional'], default: 'Public', required: true },
  isActive: { type: Boolean, default: true, index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
employeeHolidaySchema.index({ storeId: 1, date: 1 }, { unique: true });
storeScoped(employeeHolidaySchema);

const employeeShiftSchema = new Schema({
  name: { type: String, trim: true, required: true, maxlength: 80 },
  daysOfWeek: [{ type: Number, min: 0, max: 6 }],
  startTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  endTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  breakMinutes: { type: Number, min: 0, max: 480, default: 0 },
  graceMinutes: { type: Number, min: 0, max: 240, default: 0 },
  timezone: { type: String, default: 'Asia/Karachi' },
  isActive: { type: Boolean, default: true, index: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
employeeShiftSchema.index({ storeId: 1, name: 1 }, { unique: true });
storeScoped(employeeShiftSchema);

const employeeShiftAssignmentSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  shiftId: { type: ObjectId, ref: 'EmployeeShift', required: true, index: true },
  effectiveFrom: { type: Date, required: true, index: true },
  effectiveTo: { type: Date, default: null, index: true },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
employeeShiftAssignmentSchema.index({ storeId: 1, staffId: 1, effectiveFrom: -1 });
employeeShiftAssignmentSchema.index({ storeId: 1, shiftId: 1, effectiveFrom: -1 });
storeScoped(employeeShiftAssignmentSchema);

module.exports = {
  EmployeeLeaveBalance: model('EmployeeLeaveBalance', employeeLeaveBalanceSchema),
  EmployeeHoliday: model('EmployeeHoliday', employeeHolidaySchema),
  EmployeeShift: model('EmployeeShift', employeeShiftSchema),
  EmployeeShiftAssignment: model('EmployeeShiftAssignment', employeeShiftAssignmentSchema),
};
