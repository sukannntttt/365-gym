const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  password: { type: String },
  googleId: { type: String },
  authProvider: { type: String, enum: ['local', 'google'], default: 'local' },
  avatar: { type: String },
  age: Number,
  height: Number,
  weight: Number,
  goal: String,
  dietPreference: { type: String, enum: ['veg', 'non-veg'], default: 'veg' },
  role: {
    type: String,
    enum: ['member', 'athlete', 'trainer', 'admin', 'superAdmin'],
    default: 'member'
  },
  // Existing membership-related fields preserved for backward compatibility
  membershipTier: { type: String, enum: ['Free', 'Pro', 'Elite'], default: 'Free' },
  pendingTier: { type: String, enum: ['Pro', 'Elite'] },
  feeDueDate: { type: Date, default: Date.now },
  pendingTxnId: String,
  // New membership lifecycle fields (Module 1)
  membershipStatus: {
    type: String,
    enum: ['inactive', 'active', 'expired', 'suspended'],
    default: 'inactive'
  },
  membershipStart: Date,
  membershipExpiry: Date,
  suspendedAt: Date,
  suspensionReason: String,
  qrRegenerationCount: { type: Number, default: 0 },
  lastQRRotation: Date,
  // Payment entitlement verification (Module 1 data model; Module 2 enforcement)
  paymentEntitlementVerified: { type: Boolean, default: false },
  paymentEntitlementVerifiedAt: Date,
  paymentEntitlementVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  lastPaymentAuditTrailId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
  resetPasswordToken: String,
  resetPasswordExpire: Date,
  emailChangeToken: String,
  emailChangeExpire: Date,
  pendingEmail: String
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

module.exports = mongoose.models.User || mongoose.model('User', UserSchema);
