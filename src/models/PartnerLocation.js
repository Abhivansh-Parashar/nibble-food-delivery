import mongoose from "mongoose";

const partnerLocationSchema = new mongoose.Schema({
  partnerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
  coords: {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: { type: [Number] }
  },
  isAvailable: { type: Boolean, default: true },
  updatedAt: { type: Date, default: Date.now }
});

partnerLocationSchema.index({ coords: "2dsphere" });
partnerLocationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 3600 });
export const PartnerLocation = mongoose.model("PartnerLocation", partnerLocationSchema);
