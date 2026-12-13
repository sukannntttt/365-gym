/**
 * backend/models/InvalidScanLog.js
 * --------------------------------
 * Security log for invalid QR scan attempts.
 *
 * Only non-sensitive information is stored: the raw scanned QR
 * identifier is NOT stored. Instead, a hash is recorded for
 * forensic correlation without exposing sensitive data.
 */

const mongoose = require('mongoose');
const crypto = require('crypto');

const InvalidScanLogSchema = new mongoose.Schema({
  qrIdentifierHash: {
    type: String,
    trim: true,
  },
  reason: {
    type: String,
    required: true,
    enum: [
      'invalid_qr',
      'revoked_qr',
      'expired_membership',
      'suspended_membership',
      'payment_pending',
      'payment_rejected',
      'duplicate_checkin',
      'invalid_token',
      'expired_token',
      'camera_denied',
      'manual_search',
    ],
    index: true,
  },
  ip: {
    type: String,
    trim: true,
  },
  userAgent: {
    type: String,
    trim: true,
  },
  scannedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  createdAt: { type: Date, default: Date.now, index: true },
}, {
  timestamps: true,
  collection: 'invalidscanlogs'
});

InvalidScanLogSchema.index({ createdAt: -1 });
InvalidScanLogSchema.index({ reason: 1, createdAt: -1 });
InvalidScanLogSchema.index({ scannedBy: 1, createdAt: -1 });

InvalidScanLogSchema.statics.hashQRIdentifier = function (identifier) {
  return crypto.createHash('sha256').update(identifier).digest('hex');
};

module.exports = mongoose.models.InvalidScanLog || mongoose.model('InvalidScanLog', InvalidScanLogSchema);
