/**
 * backend/middleware/membership.js
 * ----------------------------------
 * Membership access-control middleware for Module 2.
 *
 * Enforces that paid membership features require:
 *   1. membershipStatus === 'active'
 *   2. paymentEntitlementVerified === true
 *   3. Not suspended (membershipStatus !== 'suspended' AND no suspendedAt)
 *   4. Not expired (membershipExpiry must be in the future or null for lifetime)
 *
 * Never trusts frontend payment status. All checks read from the database
 * document attached to req.user (loaded via auth middleware).
 *
 * These middleware functions must be placed AFTER auth() so req.user is populated.
 */

const { errorHandler } = require('./error');
const { roleAllowed } = require('../middleware/auth');

/**
 * Build a membership access error response.
 */
function membershipError(message, statusCode = 403) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.isOperational = true;
  err.clientMessage = message;
  return err;
}

/**
 * Middleware: require active, paid membership.
 *
 * Rejects if:
 *   - membershipStatus !== 'active'
 *   - paymentEntitlementVerified !== true
 *   - membershipStatus === 'suspended' OR suspendedAt is set
 *   - membershipExpiry exists and is in the past
 */
function requireActiveMembership(req, res, next) {
  const user = req.user;
  if (!user) {
    return next(membershipError('Authentication required', 401));
  }

  // Suspension takes absolute precedence
  if (user.membershipStatus === 'suspended' || user.suspendedAt) {
    return next(
      membershipError('Membership is suspended. Contact administration.', 403)
    );
  }

  // Membership must be active
  if (user.membershipStatus !== 'active') {
    return next(
      membershipError(
        `Membership is ${user.membershipStatus || 'inactive'}. Please renew to access this feature.`,
        403
      )
    );
  }

  // Payment entitlement must be verified
  if (user.paymentEntitlementVerified !== true) {
    return next(
      membershipError(
        'Membership payment has not been verified. Please complete payment verification.',
        403
      )
    );
  }

  // Membership must not be expired
  if (user.membershipExpiry && new Date(user.membershipExpiry) <= new Date()) {
    return next(
      membershipError(
        'Membership has expired. Please renew to access this feature.',
        403
      )
    );
  }

  next();
}

/**
 * Middleware: require any valid membership status (including inactive for registration flow).
 * Only blocks suspended members.
 */
function requireNotSuspended(req, res, next) {
  const user = req.user;
  if (!user) {
    return next(membershipError('Authentication required', 401));
  }

  if (user.membershipStatus === 'suspended' || user.suspendedAt) {
    return next(
      membershipError('Membership is suspended. Contact administration.', 403)
    );
  }

  next();
}

/**
 * Middleware: require admin or superAdmin role.
 * Used for payment verification routes.
 */
function requireAdminOrSuperAdmin(req, res, next) {
  const user = req.user;
  if (!user) {
    return next(membershipError('Authentication required', 401));
  }

  if (user.role !== 'admin' && user.role !== 'superAdmin') {
    return next(
      membershipError('Administrator privileges required', 403)
    );
  }

  next();
}

/**
 * Middleware: require staff/admin role for scanner routes.
 * Allows admin, superAdmin, or trainer.
 */
function staffAuth(req, res, next) {
  const user = req.user;
  if (!user) {
    return next(membershipError('Authentication required', 401));
  }

  if (user.role !== 'admin' && user.role !== 'superAdmin' && user.role !== 'trainer') {
    return next(
      membershipError('Staff privileges required', 403)
    );
  }

  next();
}

module.exports = {
  requireActiveMembership,
  requireNotSuspended,
  requireAdminOrSuperAdmin,
  staffAuth,
  membershipError,
};
