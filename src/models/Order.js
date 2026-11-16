import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema({
  menuItemId: { type: mongoose.Schema.Types.ObjectId, ref: "MenuItem", required: true },
  name: { type: String, required: true },
  quantity: { type: Number, min: 1, required: true },
  unitPrice: { type: Number, min: 0, required: true },
  addOns: [{ name: String, price: Number }]
}, { _id: false });

const statusHistorySchema = new mongoose.Schema({
  status: { type: String, required: true },
  changedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  note: String,
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  restaurantId: { type: mongoose.Schema.Types.ObjectId, ref: "Restaurant", required: true, index: true },
  partnerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, index: true },
  items: { type: [orderItemSchema], required: true },
  amountBreakup: {
    itemTotal: { type: Number, min: 0, required: true },
    deliveryFee: { type: Number, min: 0, required: true },
    taxes: { type: Number, min: 0, required: true },
    discount: { type: Number, min: 0, default: 0 },
    grandTotal: { type: Number, min: 0, required: true }
  },
  address: { label: String, line1: String, city: String, postalCode: String, coords: { type: { type: String }, coordinates: [Number] } },
  status: { type: String, enum: ["placed", "accepted", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery", "delivered", "cancelled", "rejected"], default: "placed", index: true },
  statusHistory: { type: [statusHistorySchema], default: [] },
  paymentMode: { type: String, enum: ["cod", "razorpay"], required: true },
  paymentStatus: { type: String, enum: ["pending", "paid", "failed", "refunded"], default: "pending" },
  razorpayOrderId: String,
  razorpayPaymentLinkId: String,
  razorpayQrCodeId: String,
  razorpayPaymentId: String,
  cancellationReason: String,
  otp: { type: String, select: false },
  otpAttempts: { type: Number, default: 0, select: false },
  otpWindowStartedAt: { type: Date, select: false },
  otpLockedUntil: { type: Date, select: false },
  deliveredAt: Date,
  rating: { type: Number, min: 1, max: 5 },
  review: { type: String, maxlength: 500 },
  distanceMeters: { type: Number, min: 0, default: 0 },
  deliveryMeta: {
    pickupArrivedAt: Date,
    pickupNote: String,
    pickedUpAt: Date,
    customerArrivedAt: Date,
    deliveryProof: String,
    failedDeliveryReason: String
  }
}, { timestamps: true });

orderSchema.index({ createdAt: -1 });
export const Order = mongoose.model("Order", orderSchema);
