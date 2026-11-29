import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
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
import {
  amountInPaise,
  closeUpiQr,
  createUpiQr,
  fetchUpiQr,
  findCapturedQrPayment,
  markOrderPaid,
  razorpayClient,
  razorpayDescription
} from "../services/razorpayPayments.js";

const router = Router();
router.use(requireAuth);
router.use(requireVerifiedPartner);
const transitions = {
  restaurant: {
    placed: ["accepted", "preparing", "ready_for_pickup", "rejected"],
    accepted: ["preparing", "ready_for_pickup"],
    preparing: ["ready_for_pickup"]
  },
  partner: { ready_for_pickup: ["picked_up"], picked_up: ["out_for_delivery"], out_for_delivery: ["delivered"] },
  customer: { placed: ["cancelled"], accepted: ["cancelled"] }
};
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
  if (!req.user.phone?.trim()) throw new HttpError(400, "Add your phone number before placing an order");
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
  let query = Order.find(filter).sort({ createdAt: -1 }).limit(50).populate("restaurantId", "name");
  if (req.user.role === "restaurant") query = query.populate("customerId", "name phone");
  const orders = await query;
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

// Creates a genuine Razorpay UPI QR (POST /v1/payments/qr_codes) for this order.
// If the order already has a live QR, that same QR is returned so a repeated
// request or a modal re-render cannot create a second payable QR.
router.post("/:id/payment/qr", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  assertPayable(order);

  let qr = null;
  if (order.razorpayQrCodeId) {
    try {
      const existing = await fetchUpiQr(order.razorpayQrCodeId);
      const closeBy = Number(existing.close_by)
        || Math.floor((order.razorpayQrExpiresAt?.getTime?.() ?? 0) / 1000);
      const notExpired = !closeBy || closeBy * 1000 > Date.now();
      if (existing.status === "active" && notExpired && existing.image_url) {
        qr = { id: order.razorpayQrCodeId, imageUrl: existing.image_url, amount: amountInPaise(order), expiresAt: closeBy || null };
      } else {
        await closeUpiQr(order.razorpayQrCodeId);
      }
    } catch (error) {
      // A stale QR from an old attempt must never be shown; fall through to a fresh one.
      console.warn(`Replacing unusable Razorpay QR ${order.razorpayQrCodeId}: ${razorpayDescription(error)}`);
    }
  }

  if (!qr) {
    try {
      qr = await createUpiQr(order);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      // Surface Razorpay's actual reason (for example QR Codes not being enabled
      // on the account) instead of silently creating a payment link.
      throw new HttpError(502, `Unable to generate a UPI QR: ${razorpayDescription(error)}`);
    }
    order.razorpayQrCodeId = qr.id;
    order.razorpayQrExpiresAt = qr.expiresAt ? new Date(qr.expiresAt * 1000) : undefined;
    order.razorpayPaymentLinkId = undefined;
    await order.save();
  }

  res.json({
    success: true,
    qrId: qr.id,
    qrImage: qr.imageUrl,
    amount: qr.amount ?? amountInPaise(order),
    expiresAt: qr.expiresAt ?? null
  });
}));

// Polled by the modal. The order is only settled from Razorpay's own payment
// records, never from anything the browser claims.
router.get("/:id/payment/qr", requireRole("customer"), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, customerId: req.user._id });
  if (!order) throw new HttpError(404, "Order not found");
  if (order.paymentStatus === "paid") {
    return res.json({ success: true, qrStatus: "paid", paymentStatus: "paid", expired: false });
  }
  if (!order.razorpayQrCodeId) throw new HttpError(404, "No UPI QR has been created for this order");

  let qr;
  try {
    qr = await fetchUpiQr(order.razorpayQrCodeId);
  } catch (error) {
    throw new HttpError(502, `Unable to check the UPI QR: ${razorpayDescription(error)}`);
  }

  let paid = false;
  let verificationPending = false;
  try {
    const payment = await findCapturedQrPayment(order);
    if (payment) {
      const updated = await markOrderPaid(order._id, { paymentId: payment.id, qrCodeId: order.razorpayQrCodeId });
      paid = Boolean(updated) || (await Order.findById(order._id).select("paymentStatus"))?.paymentStatus === "paid";
      if (updated) {
        req.io.to(`order:${order._id}`).emit("order:payment", { paymentStatus: "paid", paymentId: payment.id });
      }
    }
  } catch (error) {
    // A transient provider failure must not be reported as a failed payment.
    verificationPending = true;
    console.warn(`Could not verify UPI QR payment for ${order.orderNumber}: ${razorpayDescription(error)}`);
  }

  const closeBy = Number(qr.close_by)
    || Math.floor((order.razorpayQrExpiresAt?.getTime?.() ?? 0) / 1000)
    || null;
  const expired = !paid && (qr.status !== "active" || Boolean(closeBy && closeBy * 1000 <= Date.now()));

  res.json({
    success: true,
    qrId: order.razorpayQrCodeId,
    qrImage: qr.image_url ?? null,
    qrStatus: paid ? "paid" : qr.status,
    expired,
    amount: amountInPaise(order),
    expiresAt: closeBy,
    paymentStatus: paid ? "paid" : order.paymentStatus,
    ...(verificationPending ? { verificationPending: true } : {})
  });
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
    orderQuery.select("+otp");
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
      if (!req.body.deliveryCode || req.body.deliveryCode !== order.otp) {
        throw new HttpError(400, "The customer delivery code is incorrect");
      }
    }
  }
  order.status = req.body.status;
  if (req.body.status === "delivered") {
    order.deliveredAt = new Date();
    if (role === "partner") {
      order.otp = undefined;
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
    if (order.razorpayQrCodeId) await closeUpiQr(order.razorpayQrCodeId);
    if (order.razorpayPaymentLinkId) {
      try {
        const previousLink = await razorpayClient().paymentLink.fetch(order.razorpayPaymentLinkId);
        if (previousLink.status === "created") await razorpayClient().paymentLink.cancel(order.razorpayPaymentLinkId);
      } catch (error) {
        console.warn(`Could not cancel legacy payment link for ${order.orderNumber}: ${razorpayDescription(error)}`);
      }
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
