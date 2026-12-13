const mongoose = require('mongoose');

const MemberProfileSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  phone: String,
  emergencyContact: String,
  joinDate: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.models.MemberProfile || mongoose.model('MemberProfile', MemberProfileSchema);
