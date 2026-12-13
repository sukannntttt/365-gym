/**
 * backend/models/MemberQR.js
 * --------------------------
 * QR membership pass for each member.
 *
 * qrIdentifierHash stores the SHA-256 hash of the random QR identifier.
 * The raw identifier is NEVER stored — it is only displayed to the member
 * as a QR code image and rotated periodically.
 */

const mongoose = require('mongoose');
const crypto = require('crypto');

const MemberQRSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    // SHA-256 hash of the QR identifier. Never store the raw identifier.
    qrIdentifierHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'revoked'],
      default: 'active',
      index: true,
    },
    createdAt: { type: Date, default: Date.now },
    revokedAt: Date,
    // Count of how many times this QR has been regenerated
    regenerationCount: { type: Number, default: 0 },
    // One-time preview token for QR identifier display
    previewToken: { type: String, select: false },
    previewTokenExpires: { type: Date, select: false },
  },
  { timestamps: true, collection: 'memberqrs' }
);

// Index for quick lookup by member + status
MemberQRSchema.index({ member: 1, status: 1 });

// Helper: generate a cryptographically secure random QR identifier
MemberQRSchema.statics.generateQRIdentifier = function () {
  return crypto.randomBytes(24).toString('hex');
};

// Helper: hash a QR identifier for storage
MemberQRSchema.statics.hashQRIdentifier = function (identifier) {
  return crypto.createHash('sha256').update(identifier).digest('hex');
};

module.exports = mongoose.models.MemberQR || mongoose.model('MemberQR', MemberQRSchema);
