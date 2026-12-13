/**
 * backend/routes/attendance.js
 * -----------------------------
 * QR-based gym attendance management.
 *
 * Check-in validates a QR identifier + rotating token, verifies
 * membership status, payment approval, expiry, and suspension,
 * then records the check-in timestamp.
 *
 * Check-out requires an active check-in and records the checkout
 * timestamp with duration calculation.
 *
 * Duplicate check-ins are prevented at the database level via a
 * partial unique index on memberId where checkOutTime is null.
 */

const express = require('express');
const router = express.Router();
const { auth } = require('../middleware/auth');
const { staffAuth, requireAdminOrSuperAdmin } = require('../middleware/membership');
const { scannerLimiter } = require('../middleware/rateLimit');
const { body, validationResult } = require('express-validator');
const mongoose = require('mongoose');
const User = require('../models/User');
const MemberQR = require('../models/MemberQR');
const QRToken = require('../models/QRToken');
const Attendance = require('../models/Attendance');
const InvalidScanLog = require('../models/InvalidScanLog');
const AuditLog = require('../models/AuditLog');

function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      success: false,
      message: 'Validation failed.',
      errors: errors.array().map(e => ({ field: e.path || e.param, message: e.msg })),
    });
  }
  next();
}

/**
 * Helper: log an invalid scan attempt
 */
async function logInvalidScan(req, qrIdentifier, reason, scannedBy) {
  try {
    await InvalidScanLog.create({
      qrIdentifierHash: InvalidScanLog.hashQRIdentifier(qrIdentifier),
      reason,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      scannedBy: scannedBy || null,
    });
  } catch (err) {
    console.error('Invalid scan log error:', err.message);
  }
}

/**
 * POST /api/attendance/check-in
 * Validate QR identifier + rotating token, check membership status,
 * record check-in timestamp.
 */
router.post('/check-in', [
  auth,
  staffAuth,
  scannerLimiter,
  // Explicit input validation for clarity (in addition to global 100kb limit)
  body('qrIdentifier').isString().isLength({ min: 1, max: 64 }).withMessage('QR identifier is required'),
  body('scanToken').isString().isLength({ min: 1, max: 64 }).withMessage('Scan token is required'),
  handleValidationErrors,
], async (req, res) => {
  const session = await mongoose.startSession();
  try {
    await session.startTransaction();

    const { qrIdentifier, scanToken } = req.body;
    const scannedBy = req.user.id;

    if (!qrIdentifier || !scanToken) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier || '', 'invalid_qr', scannedBy);
      return res.status(400).json({
        success: false,
        message: 'QR identifier and scan token are required.',
      });
    }

    // Step 1: Verify QR identifier hash
    const qrIdentifierHash = MemberQR.hashQRIdentifier(qrIdentifier);
    const memberQR = await MemberQR.findOne({
      qrIdentifierHash,
      status: 'active',
    }).session(session);

    if (!memberQR) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'invalid_qr', scannedBy);
      return res.status(401).json({
        success: false,
        message: 'Invalid QR code.',
      });
    }

    const member = await User.findById(memberQR.member).session(session);

    // Step 2: Verify QR token (atomic: mark as used in one operation)
    const tokenHash = QRToken.hashToken(scanToken);
    const qrToken = await QRToken.findOneAndUpdate(
      {
        member: memberQR.member,
        tokenHash,
        used: false,
        expiresAt: { $gt: new Date() },
      },
      { $set: { used: true } },
      { session, new: true }
    );

    if (!qrToken) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'invalid_token', scannedBy);
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired scan token.',
      });
    }

    // Step 3: Verify membership status
    if (member.membershipStatus === 'suspended' || member.suspendedAt) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'suspended_membership', scannedBy);
      return res.status(403).json({
        success: false,
        message: 'Membership is suspended. Contact administration.',
      });
    }

    // Step 5: Verify membership is active
    if (member.membershipStatus !== 'active') {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'expired_membership', scannedBy);
      return res.status(403).json({
        success: false,
        message: `Membership is ${member.membershipStatus || 'inactive'}.`,
      });
    }

    // Step 6: Verify payment approval
    if (member.paymentEntitlementVerified !== true) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'payment_pending', scannedBy);
      return res.status(403).json({
        success: false,
        message: 'Payment has not been verified. Please complete payment verification.',
      });
    }

    // Step 7: Verify membership expiry
    if (member.membershipExpiry && new Date(member.membershipExpiry) <= new Date()) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'expired_membership', scannedBy);
      return res.status(403).json({
        success: false,
        message: 'Membership has expired.',
      });
    }

    // Step 8: Prevent duplicate active check-in
    // The partial unique index on memberId where checkOutTime is null
    // will also catch this at the database level
    const existingCheckIn = await Attendance.findOne({
      member: memberQR.member,
      checkOutTime: null,
    }).session(session);

    if (existingCheckIn) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'duplicate_checkin', scannedBy);
      return res.status(409).json({
        success: false,
        message: 'Member is already checked in.',
      });
    }

    // Step 9: Record check-in
    const attendance = await Attendance.create(
      [
        {
          member: memberQR.member,
          checkInTime: new Date(),
          attendanceStatus: 'active',
          scannedBy,
          scannedTokenHash: tokenHash,
        },
      ],
      { session }
    );

    await session.commitTransaction();

    return res.json({
      success: true,
      message: 'Check-in successful.',
      attendance: {
        id: attendance[0]._id,
        member: memberQR.member,
        checkInTime: attendance[0].checkInTime,
        status: 'active',
      },
    });
  } catch (err) {
    console.error('Check-in error:', err.message);
    return res.status(500).json({ success: false, message: 'Check-in failed' });
  }
});

/**
 * POST /api/attendance/check-out
 * Record check-out timestamp and calculate duration.
 */
router.post('/check-out', [
  auth,
  staffAuth,
  scannerLimiter,
  // Explicit input validation
  body('qrIdentifier').isString().isLength({ min: 1, max: 64 }).withMessage('QR identifier is required'),
  handleValidationErrors,
], async (req, res) => {
  const session = await mongoose.startSession();
  try {
    await session.startTransaction();

    const { qrIdentifier } = req.body;
    const scannedBy = req.user.id;

    if (!qrIdentifier) {
      await session.abortTransaction();
      await session.endSession();
      return res.status(400).json({
        success: false,
        message: 'QR identifier is required.',
      });
    }

    // Validate QR identifier
    const qrIdentifierHash = MemberQR.hashQRIdentifier(qrIdentifier);
    const memberQR = await MemberQR.findOne({
      qrIdentifierHash,
      status: 'active',
    }).session(session);

    if (!memberQR) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'invalid_qr', scannedBy);
      return res.status(401).json({
        success: false,
        message: 'Invalid QR code.',
      });
    }

    // Find active check-in
    const attendance = await Attendance.findOne({
      member: memberQR.member,
      checkOutTime: null,
      attendanceStatus: 'active',
    }).session(session);

    if (!attendance) {
      await session.abortTransaction();
      await session.endSession();
      await logInvalidScan(req, qrIdentifier, 'duplicate_checkin', scannedBy);
      return res.status(409).json({
        success: false,
        message: 'No active check-in found for this member.',
      });
    }

    // Record check-out
    const now = new Date();
    attendance.checkOutTime = now;
    attendance.attendanceStatus = 'completed';
    attendance.durationMinutes = Math.round(
      (now.getTime() - attendance.checkInTime.getTime()) / 60000
    );

    await attendance.save({ session });

    await session.commitTransaction();

    return res.json({
      success: true,
      message: 'Check-out successful.',
      attendance: {
        id: attendance._id,
        member: memberQR.member,
        checkInTime: attendance.checkInTime,
        checkOutTime: attendance.checkOutTime,
        durationMinutes: attendance.durationMinutes,
      },
    });
  } catch (err) {
    console.error('Check-out error:', err.message);
    return res.status(500).json({ success: false, message: 'Check-out failed' });
  }
});

/**
 * GET /api/attendance/history
 * Get member's own attendance history.
 */
router.get('/history', auth, async (req, res) => {
  try {
    const attendance = await Attendance.find({ member: req.user.id })
      .sort({ checkInTime: -1 })
      .limit(100)
      .populate('scannedBy', 'name email role');

    return res.json({
      success: true,
      attendance,
    });
  } catch (err) {
    console.error('Attendance history error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load attendance history' });
  }
});

/**
 * GET /api/attendance/today
 * Get today's attendance and currently inside gym (admin only).
 */
router.get('/today', [auth, requireAdminOrSuperAdmin], async (req, res) => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const todayAttendance = await Attendance.find({
      checkInTime: { $gte: today, $lt: tomorrow },
    })
      .populate('member', 'name email membershipTier')
      .populate('scannedBy', 'name email role')
      .sort({ checkInTime: -1 });

    const currentlyInside = await Attendance.find({
      checkInTime: { $lte: new Date() },
      checkOutTime: null,
      attendanceStatus: 'active',
    }).populate('member', 'name email membershipTier');

    return res.json({
      success: true,
      todayAttendance,
      currentlyInside: currentlyInside.length,
      currentlyInsideMembers: currentlyInside.map((a) => ({
        memberId: a.member._id,
        name: a.member.name,
        email: a.member.email,
        membershipTier: a.member.membershipTier,
        checkInTime: a.checkInTime,
      })),
    });
  } catch (err) {
    console.error('Today attendance error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load today attendance' });
  }
});

/**
 * GET /api/attendance/reports
 * Monthly attendance reports with search/filter (admin only).
 */
router.get('/reports', [auth, requireAdminOrSuperAdmin], async (req, res) => {
  try {
    const { memberId, startDate, endDate } = req.query;

    const filter = {};
    if (memberId) filter.member = memberId;
    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) filter.createdAt.$lte = new Date(endDate);
    }

    const attendance = await Attendance.find(filter)
      .populate('member', 'name email membershipTier')
      .populate('scannedBy', 'name email role')
      .sort({ checkInTime: -1 })
      .limit(500);

    return res.json({
      success: true,
      attendance,
      count: attendance.length,
    });
  } catch (err) {
    console.error('Attendance reports error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to load attendance reports' });
  }
});

/**
 * POST /api/attendance/invalid-scan
 * Log invalid scan attempt (staff/admin only).
 */
router.post('/invalid-scan', [
  auth,
  requireAdminOrSuperAdmin,
  // Explicit input validation
  body('qrIdentifier').isString().isLength({ min: 1, max: 64 }).withMessage('QR identifier is required'),
  body('reason').isString().isIn([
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
  ]).withMessage('Invalid reason'),
  handleValidationErrors,
], async (req, res) => {
  try {
    const { qrIdentifier, reason } = req.body;

    if (!qrIdentifier || !reason) {
      return res.status(400).json({
        success: false,
        message: 'QR identifier and reason are required.',
      });
    }

    await InvalidScanLog.create({
      qrIdentifierHash: InvalidScanLog.hashQRIdentifier(qrIdentifier),
      reason,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      scannedBy: req.user.id,
    });

    return res.json({
      success: true,
      message: 'Invalid scan logged.',
    });
  } catch (err) {
    console.error('Invalid scan log error:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to log invalid scan' });
  }
});

module.exports = router;
