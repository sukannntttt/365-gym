const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { Resend } = require('resend');
const { auth, roleAllowed } = require('../middleware/auth');
const User = require('../models/User');
const WorkoutLog = require('../models/WorkoutLog');
const Progress = require('../models/Progress');
const AdminInvitation = require('../models/AdminInvitation');

const adminAuth = roleAllowed('admin', 'superAdmin');
const superAdminAuth = roleAllowed('superAdmin');
const resend = new Resend(process.env.RESEND_API_KEY);

// ---------- GET /api/admin/users ----------
router.get('/users', [auth, adminAuth], async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ _id: -1 });
    const totalWorkouts = await WorkoutLog.countDocuments();
    const totalProgress = await Progress.countDocuments();
    return res.json({
      success: true,
      totalUsers: users.length,
      totalWorkouts,
      totalProgress,
      users,
    });
  } catch (err) {
    console.error('Admin users error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load users' });
  }
});

// ---------- POST /api/admin/invitations (super admin only) ----------
router.post('/invitations', [auth, superAdminAuth], async (req, res) => {
  try {
    const { email, role = 'admin', metadata = {} } = req.body;

    if (!email || typeof email !== 'string') {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    // Create invitation
    const invitation = await AdminInvitation.createInvitation(
      req.user,
      email,
      role,
      metadata
    );

    // Send invitation email (if email service is configured)
    try {
      const inviteUrl = `https://365-fitness-gym.netlify.app/register?token=${invitation.token}`;
      const message = `You have been invited to become an administrator of 365 FITNESS GYM.\n\n` +
        `Email: ${invitation.email}\n` +
        `Role: ${invitation.role}\n` +
        `Invitation expires: ${invitation.expiresAt.toDateString()}\n\n` +
        `Click this link to complete your registration:\n${inviteUrl}\n\n` +
        `If you did not request this invitation, please ignore this email.`;

      await resend.emails.send({
        from: 'onboarding@resend.dev',
        to: invitation.email,
        subject: '365 FITNESS GYM Admin Invitation',
        text: message,
      });
    } catch (emailError) {
      console.error('Failed to send invitation email:', emailError.message);
      // Don't fail the invitation creation if email fails
    }

    return res.json({
      success: true,
      invitation: {
        id: invitation._id,
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
        token: invitation.token, // Only return token once for security
      },
    });
  } catch (err) {
    console.error('Create invitation error:', err.message);
    return res.status(500).json({ success: false, message: err.message || 'Failed to create invitation' });
  }
});

// ---------- GET /api/admin/accept-invitation (validate token) ----------
router.get('/accept-invitation', async (req, res) => {
  try {
    const { token } = req.query;

    if (!token) {
      return res.status(400).json({ success: false, message: 'Token is required' });
    }

    const invitation = await AdminInvitation.findOne({
      token,
      status: 'pending',
      expiresAt: { $gt: new Date() },
    });

    if (!invitation) {
      return res.status(400).json({ success: false, message: 'Invalid or expired invitation' });
    }

    return res.json({
      success: true,
      invitation: {
        email: invitation.email,
        role: invitation.role,
        expiresAt: invitation.expiresAt,
      },
    });
  } catch (err) {
    console.error('Validate invitation error:', err.message);
    return res.status(400).json({ success: false, message: err.message });
  }
});

// ---------- POST /api/admin/accept-invitation (complete registration) ----------
router.post('/accept-invitation', async (req, res) => {
  try {
    const { token, name, password } = req.body;

    if (!token || !name || !password) {
      return res.status(400).json({
        success: false,
        message: 'Token, name, and password are required',
      });
    }

    const { user, invitation } = await AdminInvitation.acceptInvitation(token, {
      name,
      password,
    });

    const payload = { user: { id: user.id, role: user.role } };
    const jwtToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '7d' });

    return res.json({
      success: true,
      token: jwtToken,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('Accept invitation error:', err.message);
    return res.status(400).json({ success: false, message: err.message });
  }
});

// ---------- GET /api/admin/invitations (super admin only) ----------
router.get('/invitations', [auth, superAdminAuth], async (req, res) => {
  try {
    const invitations = await AdminInvitation.find()
      .populate('invitedBy', 'name email')
      .sort({ createdAt: -1 })
      .limit(50);

    return res.json({
      success: true,
      invitations,
      count: invitations.length,
    });
  } catch (err) {
    console.error('Get invitations error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load invitations' });
  }
});

// ---------- DELETE /api/admin/invitations/:id (super admin only) ----------
router.delete('/invitations/:id', [auth, superAdminAuth], async (req, res) => {
  try {
    const invitation = await AdminInvitation.findByIdAndDelete(req.params.id);
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Invitation not found' });
    }

    return res.json({ success: true, message: 'Invitation cancelled' });
  } catch (err) {
    console.error('Delete invitation error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to cancel invitation' });
  }
});

// ---------- POST /api/admin/pay-fee/:id (DEPRECATED) ----------
// This endpoint previously activated memberships by directly setting
// membershipTier and feeDueDate without payment verification.
// It is disabled in favor of the verified payment workflow
// (POST /api/admin/payments/:id/verify).
router.post('/pay-fee/:id', [auth, adminAuth], async (req, res) => {
  return res.status(410).json({
    success: false,
    message: 'This endpoint is deprecated. Use POST /api/admin/payments/:id/verify to verify payments instead.',
  });
});

module.exports = router;
