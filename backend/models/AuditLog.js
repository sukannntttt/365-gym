const mongoose = require('mongoose');

/**
 * AuditLog
 *
 * Immutable audit trail of security-relevant and administrative events.
 * Written as a non-blocking side-effect: a failed write must never throw
 * into the request flow or corrupt the business operation that triggered it.
 *
 * Conventions follow the rest of this codebase:
 *   - CommonJS, `mongoose.models.X || mongoose.model('X', Schema)`
 *   - ObjectId references to User where an actor is known
 *   - `timestamps: true` adds createdAt/updatedAt; `timestamp` is the
 *     authoritative event time set explicitly by the writer.
 */
const AuditLogSchema = new mongoose.Schema(
  {
    actor: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        index: true
      },
      // Role snapshot at time of the event. 'system' for background jobs,
      // 'anonymous' for unauthenticated requests.
      role: {
        type: String,
        enum: ['user', 'trainer', 'admin', 'superAdmin', 'system', 'anonymous', 'member'],
        default: 'anonymous'
      },
      // Non-identifying label (email / google subject / 'system'). Kept
      // separate from userId so unauthenticated events still carry a trace.
      label: { type: String, trim: true }
    },

    // Short, canonical verb: USER_LOGIN, ADMIN_ACCESS_DENIED, ...
    action: { type: String, required: true, index: true, trim: true },

    // Canonical resource name: 'user', 'membership', 'payment', ...
    resource: { type: String, required: true, index: true, trim: true },

    // ObjectId of the affected document when one exists. May be null for
    // collection-level events (e.g. USER_REGISTERED before the id is known,
    // or events with no natural document).
    resourceId: {
      type: mongoose.Schema.Types.ObjectId,
      index: true,
      default: null
    },

    // Authoritative event time. Default is now; writers may override for
    // reconstructed/backfilled events.
    timestamp: { type: Date, default: Date.now, index: true },

    // Request context.
    ip: { type: String, trim: true },
    userAgent: { type: String, trim: true },
    method: { type: String, trim: true },
    path: { type: String, trim: true },

    // HTTP status produced by this event (for auth denials, 401/403).
    status: { type: Number },

    // Free-form, already-sanitised context. NEVER contains passwords,
    // tokens, OTPs, or payment credentials (see services/audit.js).
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    timestamps: true,
    collection: 'auditlogs',
    // Audit records are append-only from the application's perspective.
    // No auto-update on save; the only way they change is a direct DB op.
    autoIndex: true
  }
);

// Time-ordered lookup (most common query: "show me recent activity").
AuditLogSchema.index({ timestamp: -1 });

// Per-resource timeline: "everything that happened to this document".
AuditLogSchema.index({ resource: 1, resourceId: 1, timestamp: -1 });

// Per-actor timeline: "what this user did".
AuditLogSchema.index({ 'actor.userId': 1, timestamp: -1 });

// Per-action timeline: "all logins / all fee payments / etc".
AuditLogSchema.index({ action: 1, timestamp: -1 });

module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', AuditLogSchema);