import mongoose from "mongoose";

const addOnSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  price: { type: Number, required: true, min: 0 }
}, { _id: true });

const menuItemSchema = new mongoose.Schema({
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
  name: { type: String, required: true, trim: true },
  description: String,
  price: { type: Number, required: true, min: 0 },
  category: { type: String, required: true, trim: true },
  image: String,
  isVeg: { type: Boolean, default: true },
  isAvailable: { type: Boolean, default: true },
  addOns: [addOnSchema]
}, { timestamps: true });

menuItemSchema.index({ restaurantId: 1, category: 1, isAvailable: 1 });
export const MenuItem = mongoose.model("MenuItem", menuItemSchema);
