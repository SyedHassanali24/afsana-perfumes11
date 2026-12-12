const mongoose = require('mongoose');
const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const { storeScoped, model: m } = require('./_plugins');
const model = (name, schema) => m(mongoose, name, schema);

const employeeAttendanceSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  date: { type: Date, required: true, index: true },
  status: { type: String, enum: ['Present', 'Late', 'Half Day', 'Absent', 'Remote'], required: true, default: 'Present' },
  checkInAt: Date,
  checkOutAt: Date,
  workedMinutes: { type: Number, min: 0, default: 0 },
  note: { type: String, trim: true, maxlength: 500, default: '' },
  source: { type: String, enum: ['Self', 'Admin'], default: 'Self', required: true },
  createdBy: { type: ObjectId, ref: 'User', required: true },
  updatedBy: { type: ObjectId, ref: 'User' },
}, { timestamps: true });
employeeAttendanceSchema.index({ storeId: 1, staffId: 1, date: 1 }, { unique: true });
employeeAttendanceSchema.index({ storeId: 1, date: -1, status: 1 });
storeScoped(employeeAttendanceSchema);

const employeeLeaveRequestSchema = new Schema({
  staffId: { type: ObjectId, ref: 'Staff', required: true, index: true },
  leaveType: { type: String, enum: ['Annual', 'Sick', 'Casual', 'Unpaid', 'Other'], required: true },
  fromDate: { type: Date, required: true, index: true },
  toDate: { type: Date, required: true, index: true },
  days: { type: Number, min: 1, max: 31, required: true },
  reason: { type: String, trim: true, maxlength: 500, required: true },
  status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'], default: 'Pending', required: true, index: true },
  reviewNote: { type: String, trim: true, maxlength: 500, default: '' },
  reviewedBy: { type: ObjectId, ref: 'User' },
  reviewedAt: Date,
  cancelledBy: { type: ObjectId, ref: 'User' },
  cancelledAt: Date,
  createdBy: { type: ObjectId, ref: 'User', required: true },
}, { timestamps: true });
employeeLeaveRequestSchema.index({ storeId: 1, staffId: 1, status: 1, fromDate: 1, toDate: 1 });
employeeLeaveRequestSchema.index({ storeId: 1, status: 1, fromDate: 1, toDate: 1 });
storeScoped(employeeLeaveRequestSchema);

module.exports = {
  EmployeeAttendance: model('EmployeeAttendance', employeeAttendanceSchema),
  EmployeeLeaveRequest: model('EmployeeLeaveRequest', employeeLeaveRequestSchema),
};
