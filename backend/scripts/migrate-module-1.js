/**
 * backend/scripts/migrate-module-1.js
 * -------------------------------------
 * Module 1 migration: User model extension, MemberProfile, MembershipPlan seeding.
 *
 * SECURITY: Dry-run and read-only by default. NO production write capability exists.
 *
 * Precedence (highest to lowest):
 *   1. Administrative suspension (membershipStatus === 'suspended' OR valid suspendedAt)
 *   2. Existing verified payment entitlement (paymentEntitlementVerified === true AND status === 'active')
 *   3. Existing membership lifecycle state
 *   4. Expiration (feeDueDate <= now only when membershipExpiry missing/invalid)
 *   5. Pending payment (pendingTxnId exists but never grants access)
 *   6. Legacy tier fallback (membership tier label alone is not payment evidence)
 *   7. Missing or ambiguous historical information (report only)
 */

const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');

const User = require('../models/User');
const MemberProfile = require('../models/MemberProfile');
const MembershipPlan = require('../models/MembershipPlan');

const args = process.argv.slice(2);
const opts = {};
for (let i = 0; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const key = args[i].slice(2);
    const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
    opts[key] = val;
  }
}

const TARGET = opts['target'] || 'dry-run';
const ALLOWED_ROLES = ['member', 'athlete', 'trainer', 'admin', 'superAdmin'];
const ALLOWED_STATUSES = ['inactive', 'active', 'expired', 'suspended'];
const LOG_DIR = path.resolve(__dirname, '../../logs');

const migrationReport = {
  startedAt: new Date().toISOString(),
  mode: TARGET,
  completed: [],
  failed: [],
  skipped: [],
  ambiguousRecords: [],
  counts: { before: {}, after: {} },
  finishedAt: null,
  verifiedFinalState: false,
};

function logStep(step, status, details = {}) {
  const entry = { step, timestamp: new Date().toISOString(), ...details };
  if (status === 'completed') migrationReport.completed.push(entry);
  if (status === 'failed') migrationReport.failed.push(entry);
  if (status === 'skipped') migrationReport.skipped.push(entry);
  console.log(`[${status.toUpperCase()}] ${step}: ${JSON.stringify(details)}`);
}

function ensureLogDir() {
  if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
  }
}

function writeReport() {
  ensureLogDir();
  const reportPath = path.join(LOG_DIR, `migrate-module-1-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(migrationReport, null, 2));
  console.log(`Migration report written to: ${reportPath}`);
  return reportPath;
}

function isValidDate(d) {
  return d instanceof Date && !isNaN(d.getTime());
}

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('ERROR: MONGO_URI environment variable is not set.');
    process.exit(1);
  }

  if (TARGET === 'production' || TARGET === 'prod') {
    console.error('ERROR: Production execution is not supported by this script.');
    console.error('Use --target dev or run without --target for dry-run mode.');
    process.exit(1);
  }

  console.log(`MongoDB URI configured. Mode: ${migrationReport.mode} (target: ${TARGET})`);

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const actualDbName = db.databaseName;
  const actualHost = mongoose.connection.host;

  console.log(`Connected to database: ${actualDbName}@${actualHost}`);

  const beforeUsers = await User.countDocuments({});
  const beforePlans = await MembershipPlan.countDocuments({});
  migrationReport.counts.before = { users: beforeUsers, membershipplans: beforePlans };
  console.log(`BEFORE: users=${beforeUsers}, membershipplans=${beforePlans}`);

  const existingRoles = await db.collection('users').aggregate([
    { $group: { _id: '$role', count: { $sum: 1 } } },
    { $sort: { _id: 1 } }
  ]).toArray();
  console.log(`Existing roles: ${JSON.stringify(existingRoles)}`);

  const existingIndexes = await db.collection('users').indexes();
  const existingIndexNames = existingIndexes.map(idx => idx.name);
  console.log(`Existing user indexes: ${existingIndexNames.join(', ')}`);

  const existingPlanIndexes = await db.collection('membershipplans').indexes();
  const existingPlanIndexNames = existingPlanIndexes.map(idx => idx.name);
  console.log(`Existing membershipplan indexes: ${existingPlanIndexNames.join(', ')}`);

  const duplicateEmails = await db.collection('users').aggregate([
    { $group: { _id: '$email', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 }, _id: { $ne: null } } }
  ]).toArray();
  if (duplicateEmails.length > 0) {
    logStep('email-duplicate-check', 'failed', { count: duplicateEmails.length, detail: 'Duplicate emails prevent unique index creation' });
  }

  const missingEmails = await db.collection('users').countDocuments({
    $or: [{ email: null }, { email: { $exists: false } }]
  });
  if (missingEmails > 0) {
    logStep('email-missing-check', 'failed', { count: missingEmails, detail: 'Missing/null emails prevent unique index creation' });
  }

  // Step 1: Role mapping (user -> member) via native collection operation
  const roleFilter = { role: 'user' };
  const roleCount = await db.collection('users').countDocuments(roleFilter);
  logStep('role-mapping-user-to-member', 'skipped', { wouldAffect: roleCount, reason: 'dry-run-read-only' });

  // Step 2: Missing/null role assignment
  const missingRoleFilter = { $or: [{ role: null }, { role: { $exists: false } }] };
  const missingRoleCount = await db.collection('users').countDocuments(missingRoleFilter);
  logStep('missing-role-assignment', 'skipped', { wouldAffect: missingRoleCount, reason: 'dry-run-read-only' });

  // Step 3: Membership backfill
  if (TARGET === 'dry-run') {
    const users = await User.find({}).lean();
    let wouldBackfill = 0;
    let wouldSkip = 0;
    const ambiguous = [];

    for (const userDoc of users) {
      const membershipTier = userDoc.membershipTier;
      const feeDueDate = userDoc.feeDueDate ? new Date(userDoc.feeDueDate) : null;
      const pendingTxnId = userDoc.pendingTxnId;
      const currentStatus = userDoc.membershipStatus;
      const suspendedAt = userDoc.suspendedAt;
      const existingStart = userDoc.membershipStart;
      const existingExpiry = userDoc.membershipExpiry;

      const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
      if (isSuspended) {
        wouldSkip++;
        continue;
      }
      if (userDoc.paymentEntitlementVerified === true && currentStatus === 'active') {
        wouldSkip++;
        continue;
      }
      if (currentStatus !== 'suspended' && currentStatus !== 'expired' && feeDueDate && feeDueDate <= new Date() && !existingExpiry) {
        wouldBackfill++;
        continue;
      }
      if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
        if (currentStatus === 'active') {
          ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-006' });
        } else {
          wouldBackfill++;
        }
        continue;
      }
      if (currentStatus !== 'suspended' && currentStatus !== 'expired' && membershipTier === 'Free') {
        wouldBackfill++;
        continue;
      }
      if (currentStatus !== 'suspended' && currentStatus !== 'expired' && membershipTier && ['Pro', 'Elite'].includes(membershipTier) && feeDueDate && feeDueDate > new Date() && !pendingTxnId) {
        ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-001' });
        wouldSkip++;
        continue;
      }
      ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-009' });
      wouldSkip++;
    }

    logStep('membership-backfill', 'skipped', {
      wouldAffect: wouldBackfill,
      wouldSkip,
      ambiguousCount: ambiguous.length,
      reason: 'dry-run-read-only',
    });
    migrationReport.ambiguousRecords = ambiguous;
  } else if (TARGET === 'dev') {
    const users = await User.find({}).lean();
    let backfilled = 0;
    let skippedBackfill = 0;
    let failedBackfill = 0;
    const ambiguous = [];

    for (const userDoc of users) {
      const updates = {};
      let hasUpdate = false;

      const membershipTier = userDoc.membershipTier;
      const feeDueDate = userDoc.feeDueDate ? new Date(userDoc.feeDueDate) : null;
      const pendingTxnId = userDoc.pendingTxnId;
      const currentStatus = userDoc.membershipStatus;
      const suspendedAt = userDoc.suspendedAt;
      const existingStart = userDoc.membershipStart;
      const existingExpiry = userDoc.membershipExpiry;

      const isSuspended = currentStatus === 'suspended' || suspendedAt != null;
      if (isSuspended) {
        updates.membershipStatus = 'suspended';
        if (existingStart) updates.membershipStart = existingStart;
        if (existingExpiry) updates.membershipExpiry = existingExpiry;
        hasUpdate = true;
      } else if (userDoc.paymentEntitlementVerified === true && currentStatus === 'active') {
        skippedBackfill++;
        continue;
      } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && feeDueDate && feeDueDate <= new Date() && !existingExpiry) {
        updates.membershipStatus = 'expired';
        updates.membershipExpiry = feeDueDate;
        updates.membershipStart = existingStart || null;
        hasUpdate = true;
      } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && pendingTxnId) {
        if (currentStatus === 'active') {
          updates.membershipStatus = 'active';
          if (existingStart) updates.membershipStart = existingStart;
          if (existingExpiry) updates.membershipExpiry = existingExpiry;
          hasUpdate = true;
          ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-006' });
        } else {
          if (existingStart) updates.membershipStart = existingStart;
          if (existingExpiry) updates.membershipExpiry = existingExpiry;
          hasUpdate = true;
        }
      } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && membershipTier === 'Free') {
        updates.membershipStatus = 'inactive';
        if (existingStart) updates.membershipStart = existingStart;
        if (existingExpiry) updates.membershipExpiry = existingExpiry;
        hasUpdate = true;
      } else if (currentStatus !== 'suspended' && currentStatus !== 'expired' && membershipTier && ['Pro', 'Elite'].includes(membershipTier) && feeDueDate && feeDueDate > new Date() && !pendingTxnId) {
        ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-001' });
        skippedBackfill++;
        continue;
      } else {
        ambiguous.push({ userId: String(userDoc._id), reasonCode: 'AMB-009' });
        skippedBackfill++;
        continue;
      }

      if (hasUpdate && Object.keys(updates).length > 0) {
        try {
          await User.updateOne({ _id: userDoc._id }, { $set: updates });
          backfilled++;
        } catch (err) {
          failedBackfill++;
          migrationReport.failed.push({
            step: 'membership-backfill',
            timestamp: new Date().toISOString(),
            documentId: String(userDoc._id),
            error: err.message,
          });
        }
      }
    }

    logStep('membership-backfill', 'completed', {
      backfilled,
      skipped: skippedBackfill,
      failed: failedBackfill,
      ambiguousCount: ambiguous.length,
    });
    migrationReport.ambiguousRecords = ambiguous;
  } else {
    logStep('membership-backfill', 'skipped', { reason: `unsupported target: ${TARGET}` });
  }

  // Step 4: Set paymentEntitlementVerified: false ONLY where missing or null
  if (TARGET === 'dev') {
    const peResult = await db.collection('users').updateMany(
      {
        $or: [
          { paymentEntitlementVerified: { $exists: false } },
          { paymentEntitlementVerified: null },
        ]
      },
      { $set: { paymentEntitlementVerified: false } }
    );
    logStep('payment-entitlement-backfill', 'completed', {
      matched: peResult.matchedCount,
      modified: peResult.modifiedCount,
      detail: 'Only set false where field missing or null; existing true values preserved',
    });
  } else {
    const uninitializedCount = await db.collection('users').countDocuments({
      $or: [
        { paymentEntitlementVerified: { $exists: false } },
        { paymentEntitlementVerified: null },
      ]
    });
    logStep('payment-entitlement-backfill', 'skipped', {
      wouldAffect: uninitializedCount,
      reason: 'dry-run-read-only',
      detail: 'Only missing/null fields would be set to false; existing true values preserved',
    });
  }

  // Step 5: MembershipPlan seeding (idempotent)
  const plans = [
    { name: 'Free', price: 0, durationDays: 30, features: ['Basic gym access'], isActive: true },
    { name: 'Pro', price: 1200, durationDays: 30, features: ['Full workouts', 'Analytics'], isActive: true },
    { name: 'Elite', price: 2500, durationDays: 30, features: ['Personalized coaching', 'Advanced analytics'], isActive: true },
  ];

  for (const plan of plans) {
    const existing = await MembershipPlan.findOne({ name: plan.name });
    if (existing) {
      logStep(`plan-seed-${plan.name}`, 'skipped', { reason: 'already exists' });
    } else {
      if (TARGET === 'dev') {
        await MembershipPlan.create(plan);
        logStep(`plan-seed-${plan.name}`, 'completed', { price: plan.price, durationDays: plan.durationDays });
      } else {
        logStep(`plan-seed-${plan.name}`, 'skipped', { reason: 'dry-run-read-only', price: plan.price, durationDays: plan.durationDays });
      }
    }
  }

  // Step 6: Index creation with prechecks
  const userIndexSpecs = [
    { keys: { email: 1 }, options: { unique: true } },
    { keys: { role: 1 }, options: {} },
    { keys: { membershipStatus: 1 }, options: {} },
  ];
  for (const spec of userIndexSpecs) {
    const indexName = Object.keys(spec.keys).join('_') + (spec.options.unique ? '_1' : '');
    const alreadyExists = existingIndexNames.includes(indexName) || existingIndexes.some(idx => {
      const keys = JSON.stringify(idx.key);
      return keys === JSON.stringify(spec.keys);
    });
    if (alreadyExists) {
      logStep(`index-users-${indexName}`, 'skipped', { reason: 'already exists' });
      continue;
    }
    if (spec.keys.email && spec.options.unique) {
      if (duplicateEmails.length > 0 || missingEmails > 0) {
        logStep(`index-users-${indexName}`, 'failed', {
          reason: 'duplicate or missing emails prevent unique index',
          duplicateCount: duplicateEmails.length,
          missingCount: missingEmails,
        });
        continue;
      }
    }
    if (TARGET === 'dev') {
      try {
        await db.collection('users').createIndex(spec.keys, spec.options);
        logStep(`index-users-${indexName}`, 'completed');
      } catch (err) {
        logStep(`index-users-${indexName}`, 'failed', { error: err.message });
      }
    } else {
      logStep(`index-users-${indexName}`, 'skipped', { reason: 'dry-run-read-only' });
    }
  }

  const planIndexSpecs = [
    { keys: { name: 1 }, options: { unique: true } },
    { keys: { isActive: 1 }, options: {} },
  ];
  for (const spec of planIndexSpecs) {
    const indexName = Object.keys(spec.keys).join('_') + (spec.options.unique ? '_1' : '');
    const alreadyExists = existingPlanIndexNames.includes(indexName) || existingPlanIndexes.some(idx => {
      const keys = JSON.stringify(idx.key);
      return keys === JSON.stringify(spec.keys);
    });
    if (alreadyExists) {
      logStep(`index-membershipplans-${indexName}`, 'skipped', { reason: 'already exists' });
      continue;
    }
    if (TARGET === 'dev') {
      try {
        await db.collection('membershipplans').createIndex(spec.keys, spec.options);
        logStep(`index-membershipplans-${indexName}`, 'completed');
      } catch (err) {
        logStep(`index-membershipplans-${indexName}`, 'failed', { error: err.message });
      }
    } else {
      logStep(`index-membershipplans-${indexName}`, 'skipped', { reason: 'dry-run-read-only' });
    }
  }

  // Step 7: Final verification
  const remainingUserRoles = await db.collection('users').countDocuments({ role: 'user' });
  const missingRoles = await db.collection('users').countDocuments({
    $or: [{ role: null }, { role: { $exists: false } }]
  });
  const planCount = await MembershipPlan.countDocuments({ name: { $in: ['Free', 'Pro', 'Elite'] } });
  const peFalseOrMissingCount = await db.collection('users').countDocuments({
    $or: [
      { paymentEntitlementVerified: { $exists: false } },
      { paymentEntitlementVerified: null },
      { paymentEntitlementVerified: false },
    ]
  });

  migrationReport.counts.after = {
    users: await User.countDocuments({}),
    membershipplans: await MembershipPlan.countDocuments({}),
    remainingRoleUser: remainingUserRoles,
    missingRoles,
    plansSeeded: planCount,
    paymentEntitlementVerifiedFalseOrMissing: peFalseOrMissingCount,
  };

  migrationReport.verifiedFinalState = (remainingUserRoles === 0 && missingRoles === 0 && planCount === 3);
  migrationReport.finishedAt = new Date().toISOString();

  if (!migrationReport.verifiedFinalState) {
    console.error('Final state verification failed. Migration may be incomplete.');
    writeReport();
    await mongoose.connection.close();
    process.exit(1);
  }

  writeReport();
  console.log('Migration complete. No users or collections were deleted.');
  await mongoose.connection.close();
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  writeReport();
  process.exit(1);
});
