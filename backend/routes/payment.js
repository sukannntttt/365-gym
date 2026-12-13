/**
 * backend/routes/payment.js
 * --------------------------
 * Manual UPI payment submission.
 *
 * Member submits a UPI transaction reference (UTR) and optional proof.
 * Creates a Payment record with status PENDING. Admin verification is
 * required before membership activation.
 *
 * Never trusts frontend payment status. Status changes only via
 * the admin verification endpoint.
 */

const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const User = require('../models/User');
const Payment = require('../models/Payment');
const MembershipPlan = require('../models/MembershipPlan');

// Submit UPI Transaction ID for verification
router.post('/submit-txn', auth, async (req, res) => {
  try {
    const { txnId, tier } = req.body;

    if (!txnId || typeof txnId !== 'string') {
      return res.status(400).json({ success: false, message: 'Transaction ID is required.' });
    }

    // UTR reference: alphanumeric, 12–22 characters
    const utr = txnId.toUpperCase();
    if (!/^[A-Z0-9]{12,22}$/.test(utr)) {
      return res.status(400).json({ success: false, message: 'Invalid transaction reference format.' });
    }

    // Validate tier if provided
    const validTiers = ['Free', 'Pro', 'Elite'];
    if (tier && !validTiers.includes(tier)) {
      return res.status(400).json({ success: false, message: 'Invalid membership tier.' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    // Determine the plan
    let plan = null;
    if (tier) {
      plan = await MembershipPlan.findOne({ name: tier, isActive: true });
      if (!plan) {
        return res.status(400).json({ success: false, message: 'Membership plan not found or inactive.' });
      }
    } else if (user.pendingTier) {
      plan = await MembershipPlan.findOne({ name: user.pendingTier, isActive: true });
      if (!plan) {
        return res.status(400).json({ success: false, message: 'Pending membership plan not found or inactive.' });
      }
    } else {
      return res.status(400).json({ success: false, message: 'Membership tier is required.' });
    }

    // Prevent duplicate PENDING payments for the same member
    const existingPending = await Payment.findOne({
      member: user._id,
      status: 'PENDING',
    });
    if (existingPending) {
      return res.status(409).json({
        success: false,
        message: 'A payment request is already pending. Please wait for admin review.',
      });
    }

    // Prevent duplicate UTR across all payments
    const existingUtr = await Payment.findOne({ utr });
    if (existingUtr) {
      return res.status(409).json({
        success: false,
        message: 'This transaction reference has already been submitted.',
      });
    }

    // Create payment record (PENDING status)
    const payment = await Payment.create({
      member: user._id,
      plan: plan._id,
      amount: plan.price,
      utr,
      status: 'PENDING',
    });

    // Keep legacy fields on User for backward compatibility
    user.pendingTxnId = utr;
    user.pendingTier = plan.name;
    await user.save();

    return res.json({
      success: true,
      message: 'Transaction ID submitted! Waiting for Admin approval.',
      paymentId: payment._id,
      status: payment.status,
      amount: payment.amount,
    });
  } catch (err) {
    console.error('Submit Txn Error:', err.message);
    return res.status(500).json({ success: false, message: 'Could not submit transaction' });
  }
});

// Get member's own payment history
router.get('/history', auth, async (req, res) => {
  try {
    const payments = await Payment.find({ member: req.user.id })
      .populate('plan', 'name price durationDays')
      .sort({ createdAt: -1 })
      .limit(50);

    return res.json({
      success: true,
      payments,
    });
  } catch (err) {
    console.error('Payment history error:', err.message);
    return res.status(500).json({ success: false, message: 'Could not load payment history' });
  }
});

module.exports = router;
