import mongoose from "mongoose";

const webhookEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, unique: true },
  event: String
}, { timestamps: true });

// Razorpay retries webhooks, so keeping the event IDs briefly makes replays no-ops.
webhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });
export const WebhookEvent = mongoose.model("WebhookEvent", webhookEventSchema);
