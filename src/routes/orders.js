import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import Razorpay from "razorpay";
import QRCode from "qrcode";
import { env } from "../config/env.js";
import { Cart } from "../models/Cart.js";
import { MenuItem } from "../models/MenuItem.js";
import { Order } from "../models/Order.js";
import { PartnerLocation } from "../models/PartnerLocation.js";
import { User } from "../models/User.js";
import { Notification } from "../models/Notification.js";
import { Restaurant } from "../models/Restaurant.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { requireAuth, requireRole, requireVerifiedPartner } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { calculateAmounts } from "../services/pricingService.js";
import { getRoute } from "../services/routingService.js";

const router = Router();
router.use(requireAuth);
router.use(requireVerifiedPartner);
const transitions = {
  restaurant: { placed: ["accepted", "rejected"], accepted: ["preparing"], preparing: ["ready_for_pickup"] },
  partner: { ready_for_pickup: ["picked_up"], picked_up: ["out_for_delivery"], out_for_delivery: ["delivered"] },
  customer: { placed: ["cancelled"], accepted: ["cancelled"] }
};
const DELIVERY_CODE_MAX_ATTEMPTS = 5;
const DELIVERY_CODE_WINDOW_MS = 15 * 60 * 1000;
const DELIVERY_CODE_LOCKOUT_MS = 15 * 60 * 1000;

const razorpayClient = () => new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
const orderPopulate = [
  { path: "restaurantId", select: "name slug address deliveryFee prepTimeMins location" },
  { path: "partnerId", select: "name phone" }
];

async function findVisibleOrder(req) {
  const order = await Order.findById(req.params.id).select(req.user.role === "customer" ? "+otp" : "");
  if (!order) throw new HttpError(404, "Order not found");
  const userId = req.user._id.toString();
  const allowed = req.user.role === "admin"
    || order.customerId.toString() === userId
    || order.partnerId?.toString() === userId
    || (req.user.restaurantId && order.restaurantId.toString() === req.user.restaurantId.toString());
  if (!allowed) throw new HttpError(403, "This order is not accessible to you");
  if (req.user.role === "customer" && !order.otp && !["delivered", "cancelled", "rejected"].includes(order.status)) {
    order.otp = String(crypto.randomInt(1000, 10000));
    await order.save();
  }
  return order;
}

function assertPayable(order, message = "This order is already paid") {
  if (order.paymentMode !== "razorpay") throw new HttpError(400, "This order uses cash on delivery");
  if (order.paymentStatus === "paid") throw new HttpError(409, message);
  if (order.status === "cancelled" || order.status === "rejected") throw new HttpError(409, "This order is closed");
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new HttpError(503, "Online payments are not configured yet");
}

router.post("/", requireRole("customer"), validate(z.object({
  address: z.object({ label: z.string(), line1: z.string(), city: z.string(), postalCode: z.string().optional(), coords: z.object({ type: z.literal("Point"), coordinates: z.array(z.number()).length(2) }) }),
  paymentMode: z.enum(["cod", "razorpay"]),
  couponCode: z.string().max(30).optional()
})), asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ customerId: req.user._id });
  if (!cart || !cart.items.length) throw new HttpError(400, "Your cart is empty");
  if (req.body.paymentMode === "razorpay" && (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) && env.NODE_ENV === "production") {
    throw new HttpError(503, "Online payments are not configured yet");
  }
  const restaurant = await Restaurant.findById(cart.restaurantId);
  if (!restaurant || !restaurant.isOpen) throw new HttpError(400, "Restaurant is currently unavailable");

  const subtotal = calculateAmounts(cart.items, restaurant);
  const coupons = { NIBBLE20: subtotal.itemTotal >= 299 ? Math.min(Math.round(subtotal.itemTotal * 0.2), 100) : 0, NEW50: subtotal.itemTotal >= 199 ? 50 : 0 };
  const code = req.body.couponCode?.trim().toUpperCase();
  if (code && !Object.prototype.hasOwnProperty.call(coupons, code)) throw new HttpError(400, "That coupon code is not valid");
  if (code && !coupons[code]) throw new HttpError(400, code === "NIBBLE20" ? "NIBBLE20 applies above ₹299" : "NEW50 applies above ₹199");
  const amountBreakup = calculateAmounts(cart.items, restaurant, code ? coupons[code] : 0);
  const order = await Order.create({
    orderNumber: `HB${Date.now().toString(36).toUpperCase()}${crypto.randomInt(100, 999)}`,
    customerId: req.user._id, restaurantId: restaurant._id, items: cart.items,
    amountBreakup, address: req.body.address, paymentMode: req.body.paymentMode,
    paymentStatus: "pending",
    otp: String(crypto.randomInt(1000, 10000)),
    statusHistory: [{ status: "placed", changedBy: req.user._id }]
  });
  await Cart.deleteOne({ _id: cart._id });
  const responseOrder = order.toObject();
  delete responseOrder.otp;
  req.io.to(`restaurant:${restaurant._id}`).emit("order:created", responseOrder);
  res.status(201).json({ success: true, order: responseOrder });
}));

router.post("/:id/payment/test", requireRole("customer"), asyncHandler(async (req, res) => {
  if (env.NODE_ENV === "production" || !env.ENABLE_TEST_PAYMENTS) throw new HttpError(404, "Route not found");
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  if (order.paymentMode !== "razorpay") throw new HttpError(400, "Test payment is only available for online orders");
  if (order.paymentStatus === "paid") throw new HttpError(409, "This order is already paid");
  if (order.status === "cancelled" || order.status === "rejected") throw new HttpError(409, "This order is closed");
  order.paymentStatus = "paid";
  order.razorpayPaymentId = `test_payment_${Date.now()}`;
  await order.save();
  req.io.to(`order:${order._id}`).emit("order:payment", { paymentStatus: "paid" });
  res.json({ success: true, testMode: true, order });
}));

router.post("/:id/rating", requireRole("customer"), validate(z.object({
  rating: z.number().int().min(1).max(5),
  review: z.string().max(500).optional()
})), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  if (order.status !== "delivered") throw new HttpError(400, "You can rate an order after delivery");
  order.rating = req.body.rating;
  order.review = req.body.review?.trim();
  await order.save();
  res.json({ success: true, order });
}));

router.get("/", asyncHandler(async (req, res) => {
  const filter = req.user.role === "customer" ? { customerId: req.user._id } :
    req.user.role === "restaurant" ? { restaurantId: req.user.restaurantId } : { partnerId: req.user._id };
  const orders = await Order.find(filter).sort({ createdAt: -1 }).limit(50).populate("restaurantId", "name");
  res.json({ success: true, orders });
}));

router.get("/:id/tracking", asyncHandler(async (req, res) => {
  const order = await findVisibleOrder(req);
  await order.populate({ path: "restaurantId", select: "name location address" });
  const restaurantCoords = order.restaurantId?.location?.coordinates;
  const destinationCoords = order.address?.coords?.coordinates;
  if (!restaurantCoords) throw new HttpError(409, "This restaurant has no pickup location yet");
  if (!destinationCoords) throw new HttpError(409, "This order has no delivery location");

  const route = await getRoute(restaurantCoords, destinationCoords);
  const pickup = order.statusHistory.find((entry) => entry.status === "picked_up")
    || order.statusHistory.find((entry) => entry.status === "out_for_delivery");

  res.json({
    success: true,
    tracking: {
      status: order.status,
      route: { type: "LineString", coordinates: route.coordinates },
      distanceMeters: Math.round(route.distanceMeters),
      durationSeconds: route.durationSeconds,
      source: route.source,
      pickupAt: pickup?.createdAt ?? null,
      restaurant: { name: order.restaurantId.name, coordinates: restaurantCoords },
      destination: {
        line1: order.address?.line1,
        city: order.address?.city,
        coordinates: destinationCoords
      }
    }
  });
}));

router.get("/:id", asyncHandler(async (req, res) => {
  const order = await findVisibleOrder(req);
  await order.populate(orderPopulate);
  const responseOrder = order.toObject();
  if (req.user.role === "customer") responseOrder.deliveryCode = order.otp;
  delete responseOrder.otp;
  res.json({ success: true, order: responseOrder });
}));

router.post("/:id/payment", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  assertPayable(order);

  const razorpay = razorpayClient();
  const paymentOrder = await razorpay.orders.create({
    amount: Math.round(order.amountBreakup.grandTotal * 100),
    currency: "INR",
    receipt: order.orderNumber
  });
  order.razorpayOrderId = paymentOrder.id;
  await order.save();
  res.json({ success: true, keyId: env.RAZORPAY_KEY_ID, paymentOrder });
}));

// Razorpay's UPI QR is a native UPI QR, so it can be scanned by any compatible
// UPI app. Razorpay also reconciles the payment for reliable status polling.
router.post("/:id/payment/qr", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  assertPayable(order);

  if (order.razorpayQrCodeId) {
    const previousQr = await razorpayClient().qrCode.fetch(order.razorpayQrCodeId);
    if (previousQr.status === "active") await razorpayClient().qrCode.close(order.razorpayQrCodeId);
  }
  if (order.razorpayPaymentLinkId) {
    const previousLink = await razorpayClient().paymentLink.fetch(order.razorpayPaymentLinkId);
    if (previousLink.status === "created") await razorpayClient().paymentLink.cancel(order.razorpayPaymentLinkId);
  }

  let qrImage;
  let expiresAt;
  try {
    const qr = await razorpayClient().qrCode.create({
      type: "upi_qr",
      name: `Nibble order ${order.orderNumber}`,
      usage: "single_use",
      fixed_amount: true,
      payment_amount: Math.round(order.amountBreakup.grandTotal * 100),
      description: `Payment for Nibble order ${order.orderNumber}`,
      close_by: Math.floor(Date.now() / 1000) + 30 * 60,
      notes: { orderId: order._id.toString(), orderNumber: order.orderNumber }
    });
    if (!qr.id || !qr.image_url) throw new Error("Razorpay returned an incomplete UPI QR");
    order.razorpayQrCodeId = qr.id;
    qrImage = qr.image_url;
    expiresAt = qr.close_by;
  } catch (error) {
    const link = await razorpayClient().paymentLink.create({
      amount: Math.round(order.amountBreakup.grandTotal * 100),
      currency: "INR",
      accept_partial: false,
      description: `Nibble order ${order.orderNumber}`,
      reference_id: `${order.orderNumber}-${Date.now()}`,
      expire_by: Math.floor(Date.now() / 1000) + 30 * 60,
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: { orderId: order._id.toString(), orderNumber: order.orderNumber }
    });
    const paymentUrl = link.short_url || link.url;
    if (!paymentUrl) throw new HttpError(502, `Unable to generate a UPI QR: ${error.message}`);
    qrImage = await QRCode.toDataURL(paymentUrl, {
      width: 380,
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#201b19", light: "#ffffff" }
    });
    order.razorpayPaymentLinkId = link.id;
    expiresAt = link.expire_by;
  }

  await order.save();
  res.json({ success: true, qrImage, expiresAt });
}));

router.get("/:id/payment/qr", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  if (!order.razorpayQrCodeId && !order.razorpayPaymentLinkId) throw new HttpError(404, "No UPI QR has been created for this order");

  let paymentReceived = false;
  let paymentSourceStatus;
  if (order.razorpayQrCodeId) {
    const qr = await razorpayClient().qrCode.fetch(order.razorpayQrCodeId);
    paymentSourceStatus = qr.status;
    paymentReceived = qr.payments_amount_received >= Math.round(order.amountBreakup.grandTotal * 100);
  } else {
    const link = await razorpayClient().paymentLink.fetch(order.razorpayPaymentLinkId);
    paymentSourceStatus = link.status;
    paymentReceived = link.status === "paid";
  }
  if (paymentReceived && order.paymentStatus !== "paid") {
    order.paymentStatus = "paid";
    if (order.razorpayQrCodeId) {
      const payments = await razorpayClient().qrCode.fetchAllPayments(order.razorpayQrCodeId);
      if (payments.items?.at(-1)?.id) order.razorpayPaymentId = payments.items.at(-1).id;
    }
    await order.save();
    req.io.to(`order:${order._id}`).emit("order:payment", { paymentStatus: "paid" });
  }
  res.json({ success: true, qrStatus: paymentSourceStatus, paymentStatus: order.paymentStatus });
}));

router.post("/:id/payment/verify", requireRole("customer"), validate(z.object({
  razorpayPaymentId: z.string().min(1),
  razorpaySignature: z.string().min(1)
})), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order || !order.razorpayOrderId) throw new HttpError(404, "Payment order not found");
  if (order.paymentStatus === "paid") throw new HttpError(409, "This order is already paid");
  const signature = crypto.createHmac("sha256", env.RAZORPAY_KEY_SECRET || "")
    .update(`${order.razorpayOrderId}|${req.body.razorpayPaymentId}`).digest("hex");
  const provided = String(req.body.razorpaySignature);
  const valid = provided.length === signature.length && crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(provided));
  if (!valid) throw new HttpError(400, "Payment verification failed");
  order.paymentStatus = "paid";
  await order.save();
  res.json({ success: true, order });
}));

router.post("/:id/reorder", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  const restaurant = await Restaurant.findById(order.restaurantId);
  if (!restaurant || !restaurant.isOpen) throw new HttpError(400, "This restaurant is currently unavailable");

  const menu = await MenuItem.find({ restaurantId: order.restaurantId, isAvailable: true });
  const menuById = new Map(menu.map((item) => [item._id.toString(), item]));
  const items = order.items.flatMap((old) => {
    const current = menuById.get(old.menuItemId.toString());
    return current ? [{ menuItemId: current._id, name: current.name, quantity: old.quantity, unitPrice: current.price, addOns: [] }] : [];
  });
  if (!items.length) throw new HttpError(400, "None of these dishes are available right now");

  const cart = await Cart.findOneAndUpdate(
    { customerId: req.user._id },
    { customerId: req.user._id, restaurantId: order.restaurantId, items },
    { upsert: true, new: true, runValidators: true }
  ).populate("restaurantId");
  res.json({
    success: true,
    cart,
    skipped: order.items.length - items.length
  });
}));

router.patch("/:id/status", requireRole("customer", "restaurant", "partner", "admin"), validate(z.object({
  status: z.enum(["accepted", "rejected", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery", "delivered", "cancelled"]),
  note: z.string().max(200).optional(),
  reason: z.string().max(200).optional(),
  deliveryCode: z.string().regex(/^\d{4}$/).optional()
})), asyncHandler(async (req, res) => {
  const orderQuery = Order.findById(req.params.id);
  if (req.user.role === "partner" && req.body.status === "delivered") {
    orderQuery.select("+otp +otpAttempts +otpWindowStartedAt +otpLockedUntil");
  }
  const order = await orderQuery;
  if (!order) throw new HttpError(404, "Order not found");
  const role = req.user.role;
  if (role !== "admin") {
    const belongs = role === "customer" ? order.customerId.equals(req.user._id) :
      role === "restaurant" ? Boolean(req.user.restaurantId) && order.restaurantId.equals(req.user.restaurantId) :
      order.partnerId?.equals(req.user._id);
    if (!belongs) throw new HttpError(403, "You cannot update this order");
    if (!(transitions[role]?.[order.status] ?? []).includes(req.body.status)) {
      throw new HttpError(409, `Cannot transition from ${order.status} to ${req.body.status}`);
    }
    if (req.body.status === "delivered" && role === "partner") {
      if (order.status !== "out_for_delivery") throw new HttpError(409, "Start the delivery before marking it delivered");
      const now = new Date();
      if (order.otpLockedUntil && order.otpLockedUntil > now) {
        throw new HttpError(429, "Too many incorrect delivery codes. Try again after the temporary lockout.");
      }
      if (!req.body.deliveryCode || req.body.deliveryCode !== order.otp) {
        const windowStart = new Date(now.getTime() - DELIVERY_CODE_WINDOW_MS);
        const attemptCount = {
          $add: [
            {
              $cond: [
                { $lte: [{ $ifNull: ["$otpWindowStartedAt", new Date(0)] }, windowStart] },
                0,
                { $ifNull: ["$otpAttempts", 0] }
              ]
            },
            1
          ]
        };
        const attemptState = await Order.findOneAndUpdate(
          {
            _id: order._id,
            $or: [
              { otpLockedUntil: { $exists: false } },
              { otpLockedUntil: null },
              { otpLockedUntil: { $lte: now } }
            ]
          },
          [{
            $set: {
              otpAttempts: attemptCount,
              otpWindowStartedAt: {
                $cond: [
                  { $lte: [{ $ifNull: ["$otpWindowStartedAt", new Date(0)] }, windowStart] },
                  now,
                  "$otpWindowStartedAt"
                ]
              },
              otpLockedUntil: {
                $cond: [
                  { $gte: [attemptCount, DELIVERY_CODE_MAX_ATTEMPTS] },
                  new Date(now.getTime() + DELIVERY_CODE_LOCKOUT_MS),
                  "$otpLockedUntil"
                ]
              }
            }
          }],
          { new: true }
        ).select("+otpAttempts +otpLockedUntil");
        if (!attemptState || (attemptState.otpLockedUntil && attemptState.otpLockedUntil > now)) {
          throw new HttpError(429, "Too many incorrect delivery codes. Try again after the temporary lockout.");
        }
        throw new HttpError(400, "The customer delivery code is incorrect");
      }
    }
  }
  order.status = req.body.status;
  if (req.body.status === "delivered") {
    order.deliveredAt = new Date();
    if (role === "partner") {
      order.otp = undefined;
      order.otpAttempts = 0;
      order.otpWindowStartedAt = undefined;
      order.otpLockedUntil = undefined;
    }
  }
  if (req.body.status === "cancelled" || req.body.status === "rejected") {
    order.cancellationReason = req.body.reason || req.body.note || `Closed by ${role}`;
  }

  // When the kitchen marks an order ready, hand it to the nearest available rider.
  let assignedPartnerId = null;
  if (req.body.status === "ready_for_pickup" && !order.partnerId) {
    const restaurant = await Restaurant.findById(order.restaurantId).select("location");
    if (restaurant?.location?.coordinates) {
      const onlinePartners = await User.find({
        role: "partner",
        isActive: true,
        "partnerProfile.status": "online",
        "partnerProfile.verificationStatus": "verified"
      }).select("_id").lean();
      const locations = await PartnerLocation.find({
        partnerId: { $in: onlinePartners.map((partner) => partner._id) },
        isAvailable: true,
        "coords.coordinates.0": { $exists: true },
        "coords.coordinates.1": { $exists: true }
      }).select("partnerId coords").lean();
      const [restaurantLng, restaurantLat] = restaurant.location.coordinates;
      const nearest = locations
        .map((location) => {
          const [lng, lat] = location.coords.coordinates;
          return { partnerId: location.partnerId, distance: Math.hypot(lng - restaurantLng, lat - restaurantLat) };
        })
        .sort((a, b) => a.distance - b.distance)[0];
      if (nearest?.partnerId) {
        order.partnerId = nearest.partnerId;
        assignedPartnerId = nearest.partnerId.toString();
      }
    }
  }

  if ((req.body.status === "cancelled" || req.body.status === "rejected")
    && order.paymentStatus !== "paid") {
    try {
      if (order.razorpayQrCodeId) await razorpayClient().qrCode.close(order.razorpayQrCodeId);
      if (order.razorpayPaymentLinkId) await razorpayClient().paymentLink.cancel(order.razorpayPaymentLinkId);
    } catch (error) {
      console.warn(`Could not close UPI QR for ${order.orderNumber}: ${error.message}`);
    }
  }

  order.statusHistory.push({ status: req.body.status, changedBy: req.user._id, note: req.body.note || req.body.reason });
  await order.save();
  await order.populate(orderPopulate);
  const responseOrder = order.toObject();
  delete responseOrder.otp;
  req.io.to(`order:${order._id}`).emit("order:status", responseOrder);
  if (assignedPartnerId) {
    await Notification.create({
      userId: assignedPartnerId,
      type: "order",
      title: "Delivery assigned",
      message: `Order ${order.orderNumber} is ready for pickup.`
    });
    req.io.to(`user:${assignedPartnerId}`).emit("order:assigned", responseOrder);
    req.io.to(`user:${assignedPartnerId}`).emit("order:status", responseOrder);
  }
  if (req.body.status === "ready_for_pickup" && !assignedPartnerId) {
    const onlinePartners = await User.find({
      role: "partner",
      isActive: true,
      "partnerProfile.status": "online",
      "partnerProfile.verificationStatus": "verified"
    }).select("_id").lean();
    await Notification.insertMany(onlinePartners.map((partner) => ({
      userId: partner._id,
      type: "order",
      title: "New delivery request",
      message: `Order ${order.orderNumber} is ready for pickup. Open Nibble Driver to accept it.`
    })));
    onlinePartners.forEach((partner) => req.io.to(`user:${partner._id}`).emit("order:available", order));
  }
  res.json({ success: true, order: responseOrder });
}));
export default router;
