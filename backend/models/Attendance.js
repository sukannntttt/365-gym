/**
 * backend/models/Attendance.js
 * -----------------------------
 * Check-in/check-out attendance sessions.
 *
 * Each record represents one gym visit. checkInTime is recorded when
 * a member scans in; checkOutTime is recorded when they scan out.
 * durationMinutes is calculated on check-out.
 *
 * A partial unique index on memberId where checkOutTime is null
 * prevents duplicate active check-ins at the database level.
 */

const mongoose = require('mongoose');

const AttendanceSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    checkInTime: {
      type: Date,
      required: true,
      index: true,
    },
    checkOutTime: {
      type: Date,
      index: true,
    },
    durationMinutes: {
      type: Number,
      min: 0,
    },
    attendanceStatus: {
      type: String,
      enum: ['active', 'completed'],
      default: 'active',
      index: true,
    },
    // Staff member who performed the scan
    scannedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    // QR token used for this scan (for audit traceability)
    scannedTokenHash: {
      type: String,
      trim: true,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'attendance' }
);

// Partial unique index: prevents duplicate active check-ins
// Only one document per member can have checkOutTime = null
AttendanceSchema.index(
  { member: 1, checkOutTime: 1 },
  { unique: true, partialFilterExpression: { checkOutTime: null } }
);

// Index for attendance history queries
AttendanceSchema.index({ member: 1, createdAt: -1 });
AttendanceSchema.index({ checkInTime: -1 });
AttendanceSchema.index({ attendanceStatus: 1, createdAt: -1 });

module.exports = mongoose.models.Attendance || mongoose.model('Attendance', AttendanceSchema);
