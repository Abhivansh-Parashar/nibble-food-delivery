import mongoose from "mongoose";

const restaurantSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true },
  description: String,
  cuisines: [{ type: String, trim: true }],
  location: {
    type: { type: String, enum: ["Point"], required: true, default: "Point" },
    coordinates: { type: [Number], required: true }
  },
  address: { type: String, required: true },
  coverImage: String,
  rating: { type: Number, min: 0, max: 5, default: 0 },
  priceForTwo: { type: Number, min: 0, default: 0 },
  isOpen: { type: Boolean, default: true },
  prepTimeMins: { type: Number, min: 1, default: 30 },
  deliveryFee: { type: Number, min: 0, default: 30 }
}, { timestamps: true });

restaurantSchema.index({ location: "2dsphere" });
restaurantSchema.index({ cuisines: 1, rating: -1 });

export const Restaurant = mongoose.model("Restaurant", restaurantSchema);
