const mongoose = require('mongoose');

const MembershipPlanSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
  description: { type: String, default: '' },
  price: { type: Number, required: true, min: 0 },
  durationDays: { type: Number, required: true, min: 1 },
  features: [String],
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

MembershipPlanSchema.index({ name: 1 }, { unique: true });
MembershipPlanSchema.index({ isActive: 1 });

module.exports = mongoose.models.MembershipPlan || mongoose.model('MembershipPlan', MembershipPlanSchema);
