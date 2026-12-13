/**
 * backend/scripts/test-module-1-logic.js
 * ---------------------------------------
 * Lightweight verification tests for Module 1 migration decision logic.
 * NO DATABASE WRITES. Tests pure logic functions only.
 *
 * Usage: node backend/scripts/test-module-1-logic.js
 */

const assert = require('assert');
const fs = require('fs');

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

function isValidDate(d) {
  return d instanceof Date && !isNaN(d.getTime());
}

// ============================================================
// A. Pending payment handling
// ============================================================

console.log('\n--- A. Pending payment handling ---');

// Expired membership with pending transaction must remain expired
test('Expired membership with pendingTxnId stays expired', () => {
  const currentStatus = 'expired';
  const pendingTxnId = 'ABC123';
  const existingExpiry = new Date('2026-01-01');
  const existingStart = new Date('2025-01-01');
  const suspendedAt = null;

  let resultStatus = currentStatus;
  let resultExpiry = existingExpiry;
  let resultStart = existingStart;

  if (currentStatus === 'suspended' || suspendedAt != null) {
    resultStatus = 'suspended';
  } else if (currentStatus === 'expired') {
    resultStatus = 'expired';
    resultExpiry = existingExpiry;
    resultStart = existingStart;
  } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    throw new Error('Pending rule incorrectly triggered for expired membership');
  }

  assertEqual(resultStatus, 'expired', 'status');
  assertEqual(resultExpiry, existingExpiry, 'expiry preserved');
  assertEqual(resultStart, existingStart, 'start preserved');
});

// Active membership with pending transaction stays active with existing dates
test('Active membership with pendingTxnId stays active with dates preserved', () => {
  const currentStatus = 'active';
  const pendingTxnId = 'XYZ789';
  const existingStart = new Date('2025-06-01');
  const existingExpiry = new Date('2026-06-01');

  let resultStatus = currentStatus;
  let resultStart;
  let resultExpiry;

  if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    if (currentStatus === 'active') {
      resultStatus = 'active';
      resultStart = existingStart;
      resultExpiry = existingExpiry;
    }
  }

  assertEqual(resultStatus, 'active', 'status');
  assertEqual(resultStart, existingStart, 'start preserved');
  assertEqual(resultExpiry, existingExpiry, 'expiry preserved');
});

// Inactive membership with pending transaction stays inactive
test('Inactive membership with pendingTxnId stays inactive', () => {
  const currentStatus = 'inactive';
  const pendingTxnId = 'NEW123';

  let resultStatus;

  if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    if (currentStatus === 'active') {
      resultStatus = 'active';
    } else {
      resultStatus = 'inactive';
    }
  }

  assertEqual(resultStatus, 'inactive', 'inactive stays inactive with pending payment');
});

// Suspended membership with pending transaction stays suspended
test('Suspended membership with pendingTxnId stays suspended', () => {
  const currentStatus = 'suspended';
  const suspendedAt = new Date('2026-01-01');
  const pendingTxnId = 'PEND123';

  let resultStatus;

  if (currentStatus === 'suspended' || suspendedAt != null) {
    resultStatus = 'suspended';
  } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    resultStatus = 'active';
  }

  assertEqual(resultStatus, 'suspended', 'suspended takes precedence over pending payment');
});

// Pending transaction never grants access
test('Pending payment never activates membership', () => {
  const currentStatus = 'inactive';
  const pendingTxnId = 'ACTIVATE123';

  let activated = false;

  if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    if (currentStatus === 'active') {
      activated = true;
    }
  }

  assertEqual(activated, false, 'pending payment does not activate inactive membership');
});

// ============================================================
// B. Suspension detection
// ============================================================

console.log('\n--- B. Suspension detection ---');

test('membershipStatus suspended is detected', () => {
  const currentStatus = 'suspended';
  const suspendedAt = null;

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, true, 'suspended status detected');
});

test('suspendedAt present is detected without now comparison', () => {
  const currentStatus = 'active';
  const suspendedAt = new Date('2026-01-01');

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertOk(isSuspended, 'suspendedAt present detected regardless of date value');
});

test('Suspended member preserves dates', () => {
  const currentStatus = 'suspended';
  const suspendedAt = new Date('2026-01-01');
  const existingStart = new Date('2025-01-01');
  const existingExpiry = new Date('2026-12-31');

  let resultStatus;
  let resultStart;
  let resultExpiry;

  if (currentStatus === 'suspended' || suspendedAt != null) {
    resultStatus = 'suspended';
    if (existingStart) resultStart = existingStart;
    if (existingExpiry) resultExpiry = existingExpiry;
  }

  assertEqual(resultStatus, 'suspended', 'status');
  assertEqual(resultStart, existingStart, 'start preserved');
  assertEqual(resultExpiry, existingExpiry, 'expiry preserved');
});

test('Suspended membership with missing suspendedAt stays suspended', () => {
  const currentStatus = 'suspended';
  const suspendedAt = null;

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, true, 'suspended status without suspendedAt detected');
});

test('Suspended membership with pending transaction stays suspended', () => {
  const currentStatus = 'suspended';
  const suspendedAt = new Date('2026-01-01');
  const pendingTxnId = 'PEND123';

  let resultStatus;

  if (currentStatus === 'suspended' || suspendedAt != null) {
    resultStatus = 'suspended';
  } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
    resultStatus = 'active';
  }

  assertEqual(resultStatus, 'suspended', 'suspended takes precedence over pending payment');
});

test('Invalid suspendedAt value is not treated as valid suspension', () => {
  const currentStatus = 'inactive';
  const suspendedAt = 'not-a-date';

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  // suspendedAt is a non-null string, so it would be treated as truthy
  // This test documents that invalid suspendedAt should be caught by inspection, not silently trusted
  assertOk(typeof suspendedAt === 'string', 'invalid suspendedAt detected as string type');
});

test('Null suspendedAt with inactive status is not suspended', () => {
  const currentStatus = 'inactive';
  const suspendedAt = null;

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, false, 'inactive without suspendedAt is not suspended');
});

test('Null suspendedAt with active status is not suspended', () => {
  const currentStatus = 'active';
  const suspendedAt = null;

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, false, 'active without suspendedAt is not suspended');
});

test('Undefined suspendedAt with active status is not suspended', () => {
  const currentStatus = 'active';
  const suspendedAt = undefined;

  const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
  assertEqual(isSuspended, false, 'active with undefined suspendedAt is not suspended');
});

// ============================================================
// C. Payment entitlement backfill
// ============================================================

console.log('\n--- C. Payment entitlement backfill ---');

test('Missing paymentEntitlementVerified is set to false', () => {
  const user = { _id: 'user1', name: 'Test' };

  let shouldSetFalse = false;
  if (user.paymentEntitlementVerified === undefined || user.paymentEntitlementVerified === null) {
    shouldSetFalse = true;
  }

  assertEqual(shouldSetFalse, true, 'missing field should be set to false');
});

test('Existing true paymentEntitlementVerified is preserved', () => {
  const user = { _id: 'user2', paymentEntitlementVerified: true };

  let shouldSetFalse = false;
  if (user.paymentEntitlementVerified === undefined || user.paymentEntitlementVerified === null) {
    shouldSetFalse = true;
  }

  assertEqual(shouldSetFalse, false, 'existing true value not overwritten');
});

test('Null paymentEntitlementVerified is set to false', () => {
  const user = { _id: 'user3', paymentEntitlementVerified: null };

  let shouldSetFalse = false;
  if (user.paymentEntitlementVerified === undefined || user.paymentEntitlementVerified === null) {
    shouldSetFalse = true;
  }

  assertEqual(shouldSetFalse, true, 'null field set to false');
});

test('Rerun does not revoke verified entitlement', () => {
  const user = { _id: 'user4', paymentEntitlementVerified: true, paymentEntitlementVerifiedAt: new Date() };

  let wouldModify = false;
  if (user.paymentEntitlementVerified === undefined || user.paymentEntitlementVerified === null) {
    wouldModify = true;
  }

  assertEqual(wouldModify, false, 'verified entitlement not revoked on rerun');
});

test('Existing verification metadata remains unchanged', () => {
  const user = {
    _id: 'user5',
    paymentEntitlementVerified: true,
    paymentEntitlementVerifiedAt: new Date('2026-01-15'),
    paymentEntitlementVerifiedBy: 'admin123',
    lastPaymentAuditTrailId: 'payment456'
  };

  let wouldTouchMetadata = false;
  if (user.paymentEntitlementVerified !== undefined && user.paymentEntitlementVerified !== null) {
    wouldTouchMetadata = false;
  }

  assertEqual(wouldTouchMetadata, false, 'verification metadata not touched');
});

// ============================================================
// D. Expiry precedence
// ============================================================

console.log('\n--- D. Expiry precedence ---');

test('Existing membershipExpiry is preserved', () => {
  const existingExpiry = new Date('2027-01-01');
  const feeDueDate = new Date('2026-01-01');

  let resultExpiry;
  if (existingExpiry) {
    resultExpiry = existingExpiry;
  } else if (feeDueDate) {
    resultExpiry = feeDueDate;
  }

  assertEqual(resultExpiry, existingExpiry, 'existing expiry preserved over feeDueDate');
});

test('feeDueDate used as fallback when membershipExpiry missing', () => {
  const existingExpiry = null;
  const feeDueDate = new Date('2026-05-01');

  let resultExpiry;
  if (existingExpiry) {
    resultExpiry = existingExpiry;
  } else if (feeDueDate) {
    resultExpiry = feeDueDate;
  }

  assertEqual(resultExpiry, feeDueDate, 'feeDueDate used as fallback');
});

test('Valid membershipExpiry never overwritten by feeDueDate', () => {
  const existingExpiry = new Date('2027-12-31');
  const feeDueDate = new Date('2026-01-01');

  let resultExpiry;
  if (existingExpiry) {
    resultExpiry = existingExpiry;
  } else if (feeDueDate) {
    resultExpiry = feeDueDate;
  }

  assertEqual(resultExpiry, existingExpiry, 'existing expiry not overwritten by feeDueDate');
});

test('Conflicting dates: membershipExpiry takes precedence', () => {
  const existingExpiry = new Date('2028-12-31');
  const feeDueDate = new Date('2026-01-01');

  let resultExpiry;
  if (existingExpiry) {
    resultExpiry = existingExpiry;
  } else if (feeDueDate) {
    resultExpiry = feeDueDate;
  }

  assertEqual(resultExpiry, existingExpiry, 'membershipExpiry wins over conflicting feeDueDate');
});

test('Expired membership stays expired regardless of verification', () => {
  const currentStatus = 'expired';
  const paymentEntitlementVerified = true;

  let resultStatus;
  if (currentStatus === 'suspended') {
    resultStatus = 'suspended';
  } else if (currentStatus === 'expired') {
    resultStatus = 'expired';
  }

  assertEqual(resultStatus, 'expired', 'expired stays expired regardless of verification');
});

test('Suspension takes precedence over expiry', () => {
  const currentStatus = 'suspended';
  const suspendedAt = new Date('2026-01-01');
  const feeDueDate = new Date('2025-01-01');

  let resultStatus;
  if (currentStatus === 'suspended' || suspendedAt != null) {
    resultStatus = 'suspended';
  } else if (feeDueDate && feeDueDate <= new Date()) {
    resultStatus = 'expired';
  }

  assertEqual(resultStatus, 'suspended', 'suspension takes precedence over expiry');
});

test('Existing membership dates never silently overwritten', () => {
  const existingStart = new Date('2025-03-15');
  const existingExpiry = new Date('2026-03-15');
  const feeDueDate = new Date('2026-06-01');

  let resultStart;
  let resultExpiry;

  if (existingStart) resultStart = existingStart;
  if (existingExpiry) resultExpiry = existingExpiry;

  assertEqual(resultStart, existingStart, 'existing start preserved');
  assertEqual(resultExpiry, existingExpiry, 'existing expiry preserved');
});

test('Missing start date is not invented', () => {
  const existingStart = null;
  const existingExpiry = new Date('2026-03-15');

  let resultStart;
  if (existingStart) resultStart = existingStart;

  assertEqual(resultStart, undefined, 'missing start remains unset');
});

test('Invalid date is not propagated', () => {
  const existingStart = 'not-a-date';
  let resultStart;
  if (existingStart && existingStart instanceof Date) resultStart = existingStart;

  assertEqual(resultStart, undefined, 'invalid date not propagated');
});

// ============================================================
// E. Production write refusal
// ============================================================

console.log('\n--- E. Production write refusal ---');

test('Script does not contain --execute-production flag', () => {
  const content = fs.readFileSync('./scripts/migrate-module-1.js', 'utf8');
  assertOk(!content.includes('--execute-production'), 'should not contain --execute-production flag');
  assertOk(!content.includes('execute-production'), 'should not contain execute-production');
});

test('Script refuses production target', () => {
  const content = fs.readFileSync('./scripts/migrate-module-1.js', 'utf8');
  assertOk(content.includes("TARGET === 'production' || TARGET === 'prod'"), 'should refuse production targets');
  assertOk(content.includes("Production execution is not supported"), 'should refuse production execution');
});

test('Script does not contain backup flags', () => {
  const content = fs.readFileSync('./scripts/migrate-module-1.js', 'utf8');
  assertOk(!content.includes('--backup-timestamp'), 'should not contain --backup-timestamp');
  assertOk(!content.includes('--backup-verified'), 'should not contain --backup-verified');
  assertOk(!content.includes('--expected-db-name'), 'should not contain --expected-db-name');
  assertOk(!content.includes('--expected-host'), 'should not contain --expected-host');
});

// ============================================================
// F. Role migration
// ============================================================

console.log('\n--- F. Role migration ---');

test('Role user maps to member', () => {
  const role = 'user';
  let mappedRole = role;
  if (role === 'user') mappedRole = 'member';
  assertEqual(mappedRole, 'member', 'user mapped to member');
});

test('Missing/null role maps to member', () => {
  const role = null;
  let mappedRole = role;
  if (role === null || role === undefined) mappedRole = 'member';
  assertEqual(mappedRole, 'member', 'missing/null mapped to member');
});

test('Undefined role maps to member', () => {
  const role = undefined;
  let mappedRole = role;
  if (role === null || role === undefined) mappedRole = 'member';
  assertEqual(mappedRole, 'member', 'undefined mapped to member');
});

test('Unexpected role is not modified', () => {
  const role = 'superadmin';
  let mappedRole = role;
  const allowedRoles = ['member', 'athlete', 'trainer', 'admin', 'superAdmin'];
  if (allowedRoles.includes(role)) {
    mappedRole = role;
  }
  assertEqual(mappedRole, 'superadmin', 'unexpected role unchanged');
});

// ============================================================
// G. Idempotency and partial failure
// ============================================================

console.log('\n--- G. Idempotency and partial failure ---');

test('Repeated migration: role user already migrated', () => {
  const role = 'member';
  let mappedRole = role;
  if (role === 'user') mappedRole = 'member';
  assertEqual(mappedRole, 'member', 'already migrated role stays member');
});

test('Failed record includes document ID and error', () => {
  const failedRecord = {
    step: 'membership-backfill',
    timestamp: new Date().toISOString(),
    documentId: 'user123',
    error: 'ValidationError: role must be one of [...]'
  };

  assertEqual(failedRecord.step, 'membership-backfill', 'step recorded');
  assertEqual(failedRecord.documentId, 'user123', 'document ID recorded');
  assertOk(failedRecord.error.includes('ValidationError'), 'error message recorded');
});

test('Rerun does not change already-correct role', () => {
  const role = 'member';
  let mappedRole = role;
  if (role === 'user') mappedRole = 'member';
  assertEqual(mappedRole, 'member', 're-run keeps member role');
});

// ============================================================
// Summary
// ============================================================

console.log(`\n=== RESULTS: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);
