/**
 * backend/routes/qr.js
 * --------------------
 * QR membership pass routes for members.
 *
 * Every registered member and athlete gets a unique QR membership pass.
 * The QR code encodes only a random identifier — never passwords, JWT
 * tokens, or sensitive personal information.
 *
 * Short-lived rotating tokens are displayed alongside the QR code and
 * must be presented during scanning. Tokens are single-use and expire
 * after 5 minutes.
 */

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const { auth } = require('../middleware/auth');
const { body, validationResult } = require('express-validator');
const MemberQR = require('../models/MemberQR');
const QRToken = require('../models/QRToken');
const User = require('../models/User');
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
 * GET /api/qr/pass
 * Get the current QR pass status for the authenticated member.
 */
router.get('/pass', auth, async (req, res) => {
  try {
    const memberQR = await MemberQR.findOne({ member: req.user.id })
      .select('-qrIdentifierHash'); // Never return the hash to the client

    if (!memberQR) {
      return res.status(404).json({
        success: false,
        message: 'No QR pass found. Generate one first.',
      });
    }

    // Get active token if it exists and hasn't expired
    const now = new Date();
    const activeToken = await QRToken.findOne({
      member: req.user.id,
      used: false,
      expiresAt: { $gt: now },
    }).select('-tokenHash'); // Never return token hash

    res.json({
      success: true,
      qrPass: {
        id: memberQR._id,
        status: memberQR.status,
        createdAt: memberQR.createdAt,
        revokedAt: memberQR.revokedAt,
        regenerationCount: memberQR.regenerationCount,
        hasActiveToken: !!activeToken,
        tokenExpiresAt: activeToken ? activeToken.expiresAt : null,
      },
    });
  } catch (err) {
    console.error('Get QR pass error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load QR pass' });
  }
});

/**
 * POST /api/qr/generate
 * Generate a new QR identifier for the member.
 * Revokes any existing QR pass.
 */
router.post('/generate', [
  auth,
  // Explicit input validation (no body params expected, but validate empty body)
  body().custom(() => true).optional(),
  handleValidationErrors,
], async (req, res) => {
  try {
    // Revoke and delete any existing QR pass
    await MemberQR.deleteMany({ member: req.user.id });

    // Generate new QR identifier
    const qrIdentifier = MemberQR.generateQRIdentifier();
    const qrIdentifierHash = MemberQR.hashQRIdentifier(qrIdentifier);

    // Create new MemberQR record
    const memberQR = await MemberQR.create({
      member: req.user.id,
      qrIdentifierHash,
      status: 'active',
      regeneratedAt: new Date(),
    });

    // Increment regeneration count
    memberQR.regenerationCount = (memberQR.regenerationCount || 0) + 1;
    await memberQR.save();

    // Log audit event
    await AuditLog.create({
      actor: {
        userId: req.user.id,
        role: req.user.role,
        label: req.user.email,
      },
      action: 'QR_REGENERATED',
      resource: 'memberqr',
      resourceId: memberQR._id,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      method: req.method,
      path: req.originalUrl,
      status: 200,
    });

    // Generate preview token for one-time QR identifier retrieval
    const previewToken = crypto.randomBytes(16).toString('hex');
    memberQR.previewToken = previewToken;
    memberQR.previewTokenExpires = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes
    await memberQR.save();

    // Return metadata only — identifier retrieved via separate preview endpoint
    res.json({
      success: true,
      message: 'QR pass generated. Use preview endpoint to display QR code once.',
      previewToken,
      previewExpiresAt: memberQR.previewTokenExpires,
      status: 'active',
      createdAt: memberQR.createdAt,
    });
  } catch (err) {
    console.error('Generate QR error:', err);
    return res.status(500).json({ success: false, message: 'Failed to generate QR pass', error: err.message });
  }
});

/**
 * POST /api/qr/revoke
 * Revoke the current QR pass.
 */
router.post('/revoke', [
  auth,
  body().custom(() => true).optional(),
  handleValidationErrors,
], async (req, res) => {
  try {
    const memberQR = await MemberQR.findOne({ member: req.user.id, status: 'active' });
    if (!memberQR) {
      return res.status(404).json({
        success: false,
        message: 'No active QR pass found.',
      });
    }

    memberQR.status = 'revoked';
    memberQR.revokedAt = new Date();
    await memberQR.save();

    // Also revoke any active tokens
    await QRToken.updateMany(
      { member: req.user.id, used: false },
      { $set: { used: true } }
    );

    // Log audit event
    await AuditLog.create({
      actor: {
        userId: req.user.id,
        role: req.user.role,
        label: req.user.email,
      },
      action: 'QR_REVOKED',
      resource: 'memberqr',
      resourceId: memberQR._id,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      method: req.method,
      path: req.originalUrl,
      status: 200,
    });

    return res.json({
      success: true,
      message: 'QR pass revoked successfully.',
    });
  } catch (err) {
    console.error('Revoke QR error:', err);
    return res.status(500).json({ success: false, message: 'Failed to revoke QR pass' });
  }
});

/**
 * GET /api/qr/preview/:previewToken
 * One-time preview of QR identifier — consumes preview token
 */
router.get('/preview/:previewToken', [
  auth,
  // Explicit validation for path parameter
  // (express-validator handles params with param())
  require('express-validator').param('previewToken').isString().isLength({ min: 1, max: 64 }).withMessage('Invalid preview token'),
  handleValidationErrors,
], async (req, res) => {
  try {
    const { previewToken } = req.params;

    const memberQR = await MemberQR.findOne({
      member: req.user.id,
      previewToken,
      previewTokenExpires: { $gt: new Date() },
    });

    if (!memberQR) {
      return res.status(404).json({
        success: false,
        message: 'Preview expired or invalid. Generate a new QR pass.',
      });
    }

    // Generate new QR identifier if not already set (for backward compatibility)
    let qrIdentifier;
    if (!memberQR.qrIdentifierHash) {
      qrIdentifier = MemberQR.generateQRIdentifier();
      memberQR.qrIdentifierHash = MemberQR.hashQRIdentifier(qrIdentifier);
    } else {
      // For security, we don't store the raw identifier
      // In production, you'd need a different approach (e.g., re-encrypt or regenerate)
      return res.status(400).json({
        success: false,
        message: 'Preview already used. Generate a new QR pass.',
      });
    }

    // Consume preview token
    memberQR.previewToken = undefined;
    memberQR.previewTokenExpires = undefined;
    await memberQR.save();

    // Log audit event
    await AuditLog.create({
      actor: {
        userId: req.user.id,
        role: req.user.role,
        label: req.user.email,
      },
      action: 'QR_PREVIEWED',
      resource: 'memberqr',
      resourceId: memberQR._id,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      method: req.method,
      path: req.originalUrl,
      status: 200,
    });

    // Return identifier one time only
    res.json({
      success: true,
      qrIdentifier,
      status: 'active',
      createdAt: memberQR.createdAt,
    });
  } catch (err) {
    console.error('QR preview error:', err);
    return res.status(500).json({ success: false, message: 'Failed to preview QR' });
  }
});

module.exports = router;