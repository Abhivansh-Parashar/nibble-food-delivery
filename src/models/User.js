import mongoose from "mongoose";

const addressSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true },
  line1: { type: String, required: true, trim: true },
  city: { type: String, required: true, trim: true },
  postalCode: { type: String, trim: true },
  coords: {
    type: { type: String, enum: ["Point"], default: "Point" },
    coordinates: { type: [Number], required: true }
  }
}, { _id: true });

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  phone: { type: String, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["customer", "restaurant", "partner", "admin"], default: "customer" },
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", default: null },
  addresses: [addressSchema],
  partnerProfile: {
    photo: String,
    vehicleType: { type: String, enum: ["bike", "scooter", "bicycle"] },
    vehicleNumber: String,
    drivingLicence: String,
    vehicleDocument: String,
    identityDocument: String,
    verificationStatus: { type: String, enum: ["pending", "verified", "rejected"], default: "pending" },
    bankAccountName: String,
    bankAccountNumber: String,
    bankIfsc: String,
    upiId: String,
    emergencyContactName: String,
    emergencyContactPhone: String,
    shiftStartedAt: Date,
    totalShiftSeconds: { type: Number, default: 0 },
    status: { type: String, enum: ["offline", "online", "paused"], default: "offline" }
  },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

userSchema.index({ email: 1, role: 1 }, { unique: true });
userSchema.set("toJSON", {
  transform(_document, value) {
    delete value.passwordHash;
    delete value.__v;
    return value;
  }
});

export const User = mongoose.model("User", userSchema);
