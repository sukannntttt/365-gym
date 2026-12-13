const mongoose = require('mongoose');
const crypto = require('crypto');

const AdminInvitationSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['admin', 'superAdmin'],
      required: true,
      default: 'admin',
    },
    token: {
      type: String,
      required: true,
      unique: true,
      // unique: true already creates an index, no need for index: true
    },
    expiresAt: {
      type: Date,
      required: true,
      // index: true removed - explicit index below with expireAfterSeconds
    },
    usedAt: {
      type: Date,
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'expired', 'cancelled'],
      default: 'pending',
      index: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    collection: 'admin_invitations',
  }
);

// Indexes for efficient querying
AdminInvitationSchema.index({ email: 1, status: 1 });
// token index created by unique: true
AdminInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

AdminInvitationSchema.statics.generateToken = function () {
  return crypto.randomBytes(32).toString('hex');
};

AdminInvitationSchema.statics.createInvitation = async function (inviter, email, role = 'admin', metadata = {}) {
  // Check if user already exists
  const existingUser = await mongoose.models.User.findOne({
    $or: [{ email: email.toLowerCase() }, { googleId: email }]
  });

  if (existingUser) {
    throw new Error('User already exists');
  }

  // Check if there's already a pending invitation for this email
  const existingInvitation = await this.findOne({
    email: email.toLowerCase(),
    status: 'pending',
  });

  if (existingInvitation) {
    throw new Error('Pending invitation already exists for this email');
  }

  // Generate token and expiry
  const token = this.generateToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

  // Create invitation
  const invitation = await this.create({
    email: email.toLowerCase(),
    invitedBy: inviter._id,
    role,
    token,
    expiresAt,
    metadata,
  });

  return invitation;
};

AdminInvitationSchema.statics.acceptInvitation = async function (token, userData) {
  const invitation = await this.findOne({
    token,
    status: 'pending',
    expiresAt: { $gt: new Date() },
  });

  if (!invitation) {
    throw new Error('Invalid or expired invitation');
  }

  // Check if user already exists
  const existingUser = await mongoose.models.User.findOne({
    $or: [{ email: invitation.email }, { googleId: invitation.email }],
  });

  if (existingUser) {
    throw new Error('User already exists');
  }

  // Hash password
  const bcrypt = require('bcryptjs');
  const salt = await bcrypt.genSalt(12);
  const hashedPassword = await bcrypt.hash(userData.password, salt);

  // Create user with admin role
  const user = await mongoose.models.User.create({
    name: userData.name,
    email: invitation.email,
    password: hashedPassword,
    googleId: null,
    authProvider: 'local',
    role: invitation.role,
    dietPreference: 'veg',
    membershipStatus: 'inactive',
  });

  // Mark invitation as used
  await this.findByIdAndUpdate(invitation._id, {
    status: 'accepted',
    usedAt: new Date(),
    metadata: { ...invitation.metadata, userId: user._id },
  });

  return { user, invitation };
};

module.exports = mongoose.models.AdminInvitation || mongoose.model('AdminInvitation', AdminInvitationSchema);