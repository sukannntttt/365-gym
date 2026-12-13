/**
 * backend/models/QRToken.js
 * -------------------------
 * Short-lived rotating scan tokens.
 *
 * Tokens are signed JWT-like values displayed alongside the QR code.
 * Each token is single-use: once scanned and validated, it is marked
 * used and cannot be scanned again. This prevents screenshot replay
 * attacks — a screenshot of a token becomes useless after one scan.
 */

const mongoose = require('mongoose');
const crypto = require('crypto');

const QRTokenSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    // Hash of the token value — never store raw token
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    // Nonce for single-use validation
    nonce: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    used: {
      type: Boolean,
      default: false,
      index: true,
    },
    createdAt: { type: Date, default: Date.now },
  },
  { timestamps: true, collection: 'qrcode_tokens' }
);

// Index for quick lookup by member + used status
QRTokenSchema.index({ member: 1, used: 1 });
QRTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Helper: generate a cryptographically secure random token value
QRTokenSchema.statics.generateToken = function () {
  return crypto.randomBytes(32).toString('hex');
};

// Helper: generate a nonce for single-use validation
QRTokenSchema.statics.generateNonce = function () {
  return crypto.randomBytes(16).toString('hex');
};

// Helper: hash a token value for storage
QRTokenSchema.statics.hashToken = function (token) {
  return crypto.createHash('sha256').update(token).digest('hex');
};

module.exports = mongoose.models.QRToken || mongoose.model('QRToken', QRTokenSchema);
