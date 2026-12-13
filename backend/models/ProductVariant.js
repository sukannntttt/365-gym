const mongoose = require('mongoose');

const ProductVariantSchema = new mongoose.Schema({
  productId: { type: mongoose.Schema.ObjectId, ref: 'Product', required: true },
  flavour: { type: String, required: true },
  weight: { type: String, required: true },
  price: { type: Number, required: true, min: 0 },
  stock: { type: Number, required: true, min: 0, default: 0 },
  sku: { type: String, default: '' },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.models.ProductVariant || mongoose.model('ProductVariant', ProductVariantSchema);