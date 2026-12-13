/**
 * backend/routes/admin-payments.js
 * --------------------------------
 * Admin payment verification routes.
 *
 * Only admins and superAdmins can approve or reject payments.
 * Approval verifies against gym's UPI/bank records (manual process).
 * Approval never automatically removes an administrative suspension.
 */

const express = require('express');
const router = express.Router();
const { auth, roleAllowed } = require('../middleware/auth');
const { requireActiveMembership } = require('../middleware/membership');
const mongoose = require('mongoose');
const User = require('../models/User');
const Payment = require('../models/Payment');
const MembershipPlan = require('../models/MembershipPlan');
const AuditLog = require('../models/AuditLog');

const adminAuth = roleAllowed('admin', 'superAdmin');

// ---------- GET /api/admin/payments/pending ----------
// List all pending payments with member details
router.get('/payments/pending', [auth, adminAuth], async (req, res) => {
  try {
    const payments = await Payment.find({ status: 'PENDING' })
      .populate('member', 'name email role membershipTier membershipStatus membershipExpiry')
      .populate('plan', 'name price durationDays features')
      .sort({ createdAt: 1 });

    return res.json({
      success: true,
      payments,
      count: payments.length,
    });
  } catch (err) {
    console.error('Admin pending payments error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load pending payments' });
  }
});

// ---------- POST /api/admin/payments/:id/verify ----------
// Approve or reject a payment
router.post(
  '/payments/:id/verify',
  [auth, adminAuth],
  async (req, res) => {
    try {
      const { action, rejectionReason } = req.body;

      if (!action || !['approve', 'reject'].includes(action)) {
        return res.status(400).json({
          success: false,
          message: 'Action must be "approve" or "reject".',
        });
      }

      // Rejection requires a reason
      if (action === 'reject' && (!rejectionReason || rejectionReason.trim().length === 0)) {
        return res.status(400).json({
          success: false,
          message: 'Rejection reason is required.',
        });
      }

      const payment = await Payment.findById(req.params.id)
        .populate('member', 'name email role membershipTier membershipStatus paymentEntitlementVerified suspendedAt')
        .populate('plan', 'name price durationDays');

      if (!payment) {
        return res.status(404).json({ success: false, message: 'Payment not found.' });
      }

      if (payment.status !== 'PENDING') {
        return res.status(409).json({
          success: false,
          message: `Payment is already ${payment.status.toLowerCase()}.`,
        });
      }

      const member = payment.member;
      const plan = payment.plan;
      const adminUser = req.user;

      // Prevent duplicate approvals/rejections via state check already done above
      // (PENDING status check ensures idempotency at the application level)

      // Use a MongoDB session for transactional consistency
      const session = await mongoose.startSession();
      try {
        await session.startTransaction();

        if (action === 'approve') {
          // Calculate membership dates
          const now = new Date();
          let membershipStart;
          let membershipExpiry;

          // Renewal: extend from current expiry if already active and not expired
          if (
            member.membershipStatus === 'active' &&
            member.membershipExpiry &&
            new Date(member.membershipExpiry) > now
          ) {
            membershipStart = new Date(member.membershipExpiry);
            membershipExpiry = new Date(
              membershipStart.getTime() + plan.durationDays * 24 * 60 * 60 * 1000
            );
          } else {
            // New activation: start from now
            membershipStart = new Date(now);
            membershipExpiry = new Date(
              now.getTime() + plan.durationDays * 24 * 60 * 60 * 1000
            );
          }

          // Update payment
          payment.status = 'APPROVED';
          payment.reviewedBy = adminUser._id;
          payment.reviewedAt = now;
          payment.membershipStart = membershipStart;
          payment.membershipExpiry = membershipExpiry;

          // Update member
          member.membershipStatus = 'active';
          member.membershipStart = membershipStart;
          member.membershipExpiry = membershipExpiry;
          member.paymentEntitlementVerified = true;
          member.paymentEntitlementVerifiedAt = now;
          member.paymentEntitlementVerifiedBy = adminUser._id;
          member.lastPaymentAuditTrailId = payment._id;
          // Do NOT clear suspension - suspension is independent
          // Do NOT clear pendingTxnId/pendingTier here - leave as historical record

          await payment.save({ session });
          await member.save({ session });

          // Audit log
          await AuditLog.create(
            [
              {
                actor: {
                  userId: adminUser._id,
                  role: adminUser.role,
                  label: adminUser.email,
                },
                action: 'PAYMENT_APPROVED',
                resource: 'payment',
                resourceId: payment._id,
                ip: req.ip,
                userAgent: req.get('User-Agent'),
                method: req.method,
                path: req.originalUrl,
                status: 200,
                metadata: {
                  memberId: member._id,
                  memberEmail: member.email,
                  planName: plan.name,
                  amount: plan.price,
                  utr: payment.utr,
                  membershipStart,
                  membershipExpiry,
                },
              },
            ],
            { session }
          );

          await session.commitTransaction();
        } else {
          // action === 'reject'
          payment.status = 'REJECTED';
          payment.reviewedBy = adminUser._id;
          payment.reviewedAt = now;
          payment.rejectionReason = rejectionReason.trim();

          await payment.save({ session });

          // Audit log
          await AuditLog.create(
            [
              {
                actor: {
                  userId: adminUser._id,
                  role: adminUser.role,
                  label: adminUser.email,
                },
                action: 'PAYMENT_REJECTED',
                resource: 'payment',
                resourceId: payment._id,
                ip: req.ip,
                userAgent: req.get('User-Agent'),
                method: req.method,
                path: req.originalUrl,
                status: 200,
                metadata: {
                  memberId: member._id,
                  memberEmail: member.email,
                  planName: plan.name,
                  amount: plan.price,
                  utr: payment.utr,
                  rejectionReason,
                },
              },
            ],
            { session }
          );

          await session.commitTransaction();
        }

        return res.json({
          success: true,
          message: `Payment ${action}d successfully.`,
          payment: {
            id: payment._id,
            status: payment.status,
            reviewedBy: payment.reviewedBy,
            reviewedAt: payment.reviewedAt,
            rejectionReason: payment.rejectionReason,
          },
        });
      } catch (err) {
        await session.abortTransaction();
        throw err;
      } finally {
        await session.endSession();
      }
    } catch (err) {
      console.error('Payment verification error:', err.message);
      return res.status(500).json({ success: false, message: 'Payment verification failed' });
    }
  }
);

// ---------- GET /api/admin/payments/history ----------
// List all payments with optional status filter
router.get('/payments/history', [auth, adminAuth], async (req, res) => {
  try {
    const { status } = req.query;

    const filter = {};
    if (status && ['PENDING', 'APPROVED', 'REJECTED', 'REFUNDED'].includes(status)) {
      filter.status = status;
    }

    const payments = await Payment.find(filter)
      .populate('member', 'name email role membershipTier membershipStatus')
      .populate('plan', 'name price durationDays')
      .populate('reviewedBy', 'name email role')
      .sort({ createdAt: -1 })
      .limit(100);

    return res.json({
      success: true,
      payments,
      count: payments.length,
    });
  } catch (err) {
    console.error('Admin payment history error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load payment history' });
  }
});

module.exports = router;
