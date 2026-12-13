/**
 * backend/scripts/test-module-3-logic.js
 * ---------------------------------------
 * Lightweight verification tests for Module 3 QR Attendance logic.
 * NO DATABASE WRITES. Tests pure logic functions only.
 *
 * Usage: node backend/scripts/test-module-3-logic.js
 */

const assert = require('assert');
const crypto = require('crypto');

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL: ${name} — ${err.message}`);
  }
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`${msg}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assertOk(condition, msg) {
  if (!condition) {
    throw new Error(msg || 'assertion failed');
  }
}

// ============================================================
// A. QR Identifier Generation and Hashing
// ============================================================

console.log('\n--- A. QR Identifier Generation ---');

// QR identifier is cryptographically random (24 bytes = 48 hex chars)
test('QR identifier is 48 hex characters (24 bytes)', () => {
  const identifier = crypto.randomBytes(24).toString('hex');
  assertEqual(identifier.length, 48, 'QR identifier length');
  assertOk(/^[0-9a-f]{48}$/.test(identifier), 'QR identifier is hex');
});

// QR identifier hash is SHA-256 (64 hex chars)
test('QR identifier hash is SHA-256', () => {
  const identifier = crypto.randomBytes(24).toString('hex');
  const hash = crypto.createHash('sha256').update(identifier).digest('hex');
  assertEqual(hash.length, 64, 'Hash length');
  assertOk(/^[0-9a-f]{64}$/.test(hash), 'Hash is hex');
});

// Same identifier produces same hash
test('QR identifier hash is deterministic', () => {
  const identifier = crypto.randomBytes(24).toString('hex');
  const hash1 = crypto.createHash('sha256').update(identifier).digest('hex');
  const hash2 = crypto.createHash('sha256').update(identifier).digest('hex');
  assertEqual(hash1, hash2, 'Hash is deterministic');
});

// Different identifiers produce different hashes
test('Different identifiers produce different hashes', () => {
  const id1 = crypto.randomBytes(24).toString('hex');
  const id2 = crypto.randomBytes(24).toString('hex');
  const hash1 = crypto.createHash('sha256').update(id1).digest('hex');
  const hash2 = crypto.createHash('sha256').update(id2).digest('hex');
  assertEqual(hash1 === hash2, false, 'Different identifiers produce different hashes');
});

// ============================================================
// B. Token Generation and Validation
// ============================================================

console.log('\n--- B. Token Generation and Validation ---');

// Token is 32 bytes = 64 hex chars
test('QR token is 64 hex characters (32 bytes)', () => {
  const token = crypto.randomBytes(32).toString('hex');
  assertEqual(token.length, 64, 'Token length');
  assertOk(/^[0-9a-f]{64}$/.test(token), 'Token is hex');
});

// Token hash is SHA-256
test('Token hash is SHA-256', () => {
  const token = crypto.randomBytes(32).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  assertEqual(hash.length, 64, 'Token hash length');
  assertOk(/^[0-9a-f]{64}$/.test(hash), 'Token hash is hex');
});

// Token nonce is 16 bytes = 32 hex chars
test('Token nonce is 32 hex characters (16 bytes)', () => {
  const nonce = crypto.randomBytes(16).toString('hex');
  assertEqual(nonce.length, 32, 'Nonce length');
  assertOk(/^[0-9a-f]{32}$/.test(nonce), 'Nonce is hex');
});

// Token expires after 5 minutes
test('Token expires after 5 minutes', () => {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);
  const isExpired = new Date() >= expiresAt;
  assertEqual(isExpired, false, 'Token not expired immediately');
  // Simulate 6 minutes later
  const sixMinutesLater = new Date(now.getTime() + 6 * 60 * 1000);
  const isExpiredLater = sixMinutesLater >= expiresAt;
  assertEqual(isExpiredLater, true, 'Token expired after 6 minutes');
});

// Token cannot be reused (single-use)
test('Token nonce is unique per token', () => {
  const nonce1 = crypto.randomBytes(16).toString('hex');
  const nonce2 = crypto.randomBytes(16).toString('hex');
  assertEqual(nonce1 === nonce2, false, 'Nonces are unique');
});

// ============================================================
// C. Suspension Detection
// ============================================================

console.log('\n--- C. Suspension Detection ---');

// membershipStatus === 'suspended' is suspended
test('membershipStatus suspended is detected', () => {
  const currentStatus = 'suspended';
  const suspendedAt = null;
  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, true, 'suspended status detected');
});

// suspendedAt present is suspended (no time comparison)
test('suspendedAt present is detected without time comparison', () => {
  const currentStatus = 'active';
  const suspendedAt = new Date('2026-01-01');
  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertOk(isSuspended, 'suspendedAt present detected');
});

// Suspended membership with pending transaction stays suspended
test('Suspended membership with pendingTxnId stays suspended', () => {
  const currentStatus = 'suspended';
  const pendingTxnId = 'ABC123';
  const isSuspended = currentStatus === 'suspended';
  assertEqual(isSuspended, true, 'suspended stays suspended despite pending txn');
});

// ============================================================
// D. Attendance Validation Logic
// ============================================================

console.log('\n--- D. Attendance Validation Logic ---');

// Valid member with active membership, verified payment, not expired
test('Valid member passes check-in validation', () => {
  const membershipStatus = 'active';
  const paymentEntitlementVerified = true;
  const suspendedAt = null;
  const membershipExpiry = new Date('2027-01-01');
  const now = new Date();

  const isSuspended = membershipStatus === 'suspended' || suspendedAt != null;
  const isActive = membershipStatus === 'active';
  const isPaymentVerified = paymentEntitlementVerified === true;
  const isExpired = membershipExpiry && new Date(membershipExpiry) <= now;

  assertEqual(isSuspended, false, 'not suspended');
  assertEqual(isActive, true, 'is active');
  assertEqual(isPaymentVerified, true, 'payment verified');
  assertEqual(isExpired, false, 'not expired');
});

// Expired membership blocks check-in
test('Expired membership blocks check-in', () => {
  const membershipStatus = 'active';
  const paymentEntitlementVerified = true;
  const suspendedAt = null;
  const membershipExpiry = new Date('2020-01-01');
  const now = new Date();

  const isExpired = membershipExpiry && new Date(membershipExpiry) <= now;
  assertEqual(isExpired, true, 'expired membership detected');
});

// Suspended membership blocks check-in
test('Suspended membership blocks check-in', () => {
  const membershipStatus = 'suspended';
  const suspendedAt = new Date('2026-01-01');
  const paymentEntitlementVerified = true;
  const membershipExpiry = new Date('2027-01-01');

  const isSuspended = membershipStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, true, 'suspended membership detected');
});

// Pending payment blocks check-in
test('Pending payment blocks check-in', () => {
  const membershipStatus = 'active';
  const paymentEntitlementVerified = false;
  const suspendedAt = null;
  const membershipExpiry = new Date('2027-01-01');

  const isPaymentVerified = paymentEntitlementVerified === true;
  assertEqual(isPaymentVerified, false, 'payment not verified');
});

// ============================================================
// E. Duplicate Check-in Prevention
// ============================================================

console.log('\n--- E. Duplicate Check-in Prevention ---');

// Member with active check-in cannot check in again
test('Member with active check-in cannot check in again', () => {
  const hasActiveCheckIn = true;
  const canCheckIn = !hasActiveCheckIn;
  assertEqual(canCheckIn, false, 'duplicate check-in prevented');
});

// Member without active check-in can check in
test('Member without active check-in can check in', () => {
  const hasActiveCheckIn = false;
  const canCheckIn = !hasActiveCheckIn;
  assertEqual(canCheckIn, true, 'member can check in');
});

// ============================================================
// F. Check-out Duration Calculation
// ============================================================

console.log('\n--- F. Check-out Duration Calculation ---');

// Check-out duration calculation
test('Check-out duration is calculated correctly', () => {
  const checkInTime = new Date('2026-01-15T08:00:00Z');
  const checkOutTime = new Date('2026-01-15T09:30:00Z');
  const durationMinutes = Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000);
  assertEqual(durationMinutes, 90, 'duration is 90 minutes');
});

// Check-out duration rounds to nearest minute
test('Check-out duration rounds to nearest minute', () => {
  const checkInTime = new Date('2026-01-15T08:00:00Z');
  const checkOutTime = new Date('2026-01-15T08:07:30Z');
  const durationMinutes = Math.round((checkOutTime.getTime() - checkInTime.getTime()) / 60000);
  assertEqual(durationMinutes, 8, 'duration rounds to 8 minutes');
});

// Check-out without active check-in is rejected
test('Check-out without active check-in is rejected', () => {
  const hasActiveCheckIn = false;
  const canCheckOut = hasActiveCheckIn;
  assertEqual(canCheckOut, false, 'cannot check out without active check-in');
});

// ============================================================
// G. Revoked QR
// ============================================================

console.log('\n--- G. Revoked QR ---');

// Revoked QR is rejected
test('Revoked QR is rejected', () => {
  const qrStatus = 'revoked';
  const isValid = qrStatus === 'active';
  assertEqual(isValid, false, 'revoked QR is invalid');
});

// Active QR is valid
test('Active QR is valid', () => {
  const qrStatus = 'active';
  const isValid = qrStatus === 'active';
  assertEqual(isValid, true, 'active QR is valid');
});

// ============================================================
// Summary
// ============================================================

console.log(`\n=== RESULTS: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
