import mongoose from "mongoose";

const supportTicketSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", default: null },
  category: { type: String, enum: ["order", "payment", "safety", "account", "other"], required: true },
  message: { type: String, required: true, maxlength: 1000 },
  status: { type: String, enum: ["open", "in_progress", "resolved"], default: "open", index: true },
  response: { type: String, maxlength: 1000 }
}, { timestamps: true });

export const SupportTicket = mongoose.model("SupportTicket", supportTicketSchema);
