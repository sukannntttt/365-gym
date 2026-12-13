const mongoose = require('mongoose');

const CartItemSchema = new mongoose.Schema({
  variantId: { type: mongoose.Schema.ObjectId, ref: 'ProductVariant', required: true },
  qty: { type: Number, required: true, min: 1, default: 1 }
});

const CartSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.ObjectId, ref: 'User', required: true, unique: true },
  items: [CartItemSchema]
}, { timestamps: true });

module.exports = mongoose.models.Cart || mongoose.model('Cart', CartSchema);