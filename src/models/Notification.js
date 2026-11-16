import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  type: { type: String, enum: ["order", "shift", "support", "system"], default: "system" },
  title: { type: String, required: true, maxlength: 120 },
  message: { type: String, required: true, maxlength: 500 },
  readAt: Date
}, { timestamps: true });

notificationSchema.index({ userId: 1, createdAt: -1 });
export const Notification = mongoose.model("Notification", notificationSchema);
