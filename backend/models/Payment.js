/**
 * backend/models/Payment.js
 * --------------------------
 * Manual UPI payment record.
 *
 * Represents a member's payment submission for membership purchase,
 * renewal, or upgrade. Status lifecycle:
 *
 *   PENDING   -> Member submitted UTR + proof, awaiting admin review
 *   APPROVED  -> Admin verified against gym's UPI/bank records
 *   REJECTED  -> Admin rejected (rejectionReason required)
 *   REFUNDED  -> Approved payment refunded
 *
 * Never trust frontend payment status. Status changes only via
 * admin verification endpoint.
 */

const mongoose = require('mongoose');

const PaymentSchema = new mongoose.Schema(
  {
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    plan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MembershipPlan',
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    // UPI transaction reference / UTR provided by the member
    utr: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    // URL to uploaded payment proof image (stored externally)
    proofUrl: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'REFUNDED'],
      default: 'PENDING',
      index: true,
    },
    // Admin who performed the verification action
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    reviewedAt: Date,
    // Required when status is REJECTED
    rejectionReason: {
      type: String,
      trim: true,
    },
    // Membership dates set on approval
    membershipStart: Date,
    membershipExpiry: Date,
    // Invoice/receipt URL generated after approval
    invoiceUrl: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
    collection: 'payments',
  },
);

// Indexes for common queries
PaymentSchema.index({ member: 1, status: 1 });
PaymentSchema.index({ createdAt: -1 });
PaymentSchema.index({ status: 1, createdAt: -1 });

// Prevent duplicate approved payments for the same member+plan combination
// (soft prevention at application level too; DB unique index on member+plan+status=APPROVED
// is not directly expressible, so we enforce in application logic)
PaymentSchema.index({ member: 1, plan: 1, status: 1 });

module.exports = mongoose.models.Payment || mongoose.model('Payment', PaymentSchema);
