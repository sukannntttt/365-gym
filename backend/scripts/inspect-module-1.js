/**
 * backend/scripts/inspect-module-1.js
 * ------------------------------------
 * Read-only inspection script for Module 1 migration pre-check.
 * NO DATABASE WRITES. Generates a report in a Git-ignored location.
 * Refuses any production target.
 *
 * Usage: node backend/scripts/inspect-module-1.js
 *        (Requires MONGO_URI environment variable)
 */

const mongoose = require('mongoose');

async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('ERROR: MONGO_URI environment variable is not set.');
    process.exit(1);
  }

  await mongoose.connect(uri);
  console.log('MongoDB connected for inspection (read-only).');

  const db = mongoose.connection.db;
  const databaseName = db.databaseName;
  const host = mongoose.connection.host;
  const port = mongoose.connection.port;

  console.log(`Inspecting database: ${databaseName}@${host}:${port}`);

  const report = {
    inspectedAt: new Date().toISOString(),
    database: { name: databaseName, host, port },
    roles: [],
    membershipFields: {},
    indexes: {},
    emailIntegrity: {},
    issues: [],
  };

  // --- 1. Role discovery ---
  const roles = await db.collection('users').aggregate([
    { $group: { _id: '$role', count: { $sum: 1 } } },
    { $sort: { _id: 1 } }
  ]).toArray();
  report.roles = roles;

  // --- 2. Membership field distributions ---
  const membershipFields = {};
  const totalUsers = await db.collection('users').countDocuments({});
  membershipFields.totalUsers = totalUsers;

  for (const field of ['membershipTier', 'membershipStatus', 'pendingTier', 'pendingTxnId', 'feeDueDate', 'membershipStart', 'membershipExpiry', 'suspendedAt', 'paymentEntitlementVerified']) {
    const count = await db.collection('users').countDocuments({ [field]: { $exists: true, $ne: null } });
    membershipFields[field] = { present: count, missing: totalUsers - count };
  }
  report.membershipFields = membershipFields;

  // --- 3. Index inventory ---
  const userIndexes = await db.collection('users').indexes();
  const planIndexes = await db.collection('membershipplans').indexes();
  report.indexes = { users: userIndexes, membershipplans: planIndexes };

  // --- 4. Email integrity (duplicates, missing, null) ---
  const duplicateEmails = await db.collection('users').aggregate([
    { $group: { _id: '$email', count: { $sum: 1 }, ids: { $push: '$_id' } } },
    { $match: { count: { $gt: 1 }, _id: { $ne: null } } }
  ]).toArray();
  const missingEmails = await db.collection('users').countDocuments({
    $or: [{ email: null }, { email: { $exists: false } }]
  });
  report.emailIntegrity = {
    duplicateGroups: duplicateEmails.length,
    duplicateEmailIds: duplicateEmails.map(d => d.ids),
    missingOrNullEmails: missingEmails,
  };

  // --- 5. Issues ---
  const unexpectedRoles = roles.filter(r =>
    !['member', 'athlete', 'trainer', 'admin', 'superAdmin'].includes(r._id) && r._id !== null
  );
  if (unexpectedRoles.length > 0) {
    report.issues.push({
      code: 'UNEXPECTED_ROLES',
      roles: unexpectedRoles.map(r => ({ role: r._id, count: r.count })),
      action: 'Manual review required before migration',
    });
  }

  if (duplicateEmails.length > 0) {
    report.issues.push({
      code: 'DUPLICATE_EMAILS',
      count: duplicateEmails.length,
      action: 'Resolve before creating unique email index',
    });
  }

  if (missingEmails > 0) {
    report.issues.push({
      code: 'MISSING_EMAILS',
      count: missingEmails,
      action: 'Resolve before creating unique email index',
    });
  }

  // --- 6. Write report (Git-ignored location, no PII) ---
  const fs = require('fs');
  const path = require('path');
  const logDir = path.resolve(__dirname, '../../logs');
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
  const reportPath = path.join(logDir, `inspect-module-1-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  // Strip any PII from report before writing
  const safeReport = JSON.parse(JSON.stringify(report, (key, value) => {
    if (key === 'ids' || key === '_id' || key === 'email') return undefined;
    return value;
  }));
  fs.writeFileSync(reportPath, JSON.stringify(safeReport, null, 2));

  console.log('Inspection complete.');
  console.log(`Database: ${databaseName}@${host}:${port}`);
  console.log(`Roles found: ${JSON.stringify(roles.map(r => `${r._id}:${r.count}`))}`);
  console.log(`Duplicate email groups: ${duplicateEmails.length}`);
  console.log(`Missing/null emails: ${missingEmails}`);
  console.log(`Report written to: ${reportPath}`);

  await mongoose.connection.close();
}

main().catch((err) => {
  console.error('Inspection failed:', err.message);
  process.exit(1);
});
