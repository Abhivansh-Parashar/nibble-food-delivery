import { Router } from "express";
import { z } from "zod";
import { PartnerLocation } from "../models/PartnerLocation.js";
import { Order } from "../models/Order.js";
import { User } from "../models/User.js";
import { Notification } from "../models/Notification.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { requireAuth, requireRole, requireVerifiedPartner } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();
router.use(requireAuth);

router.get("/profile", requireRole("partner", "admin"), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id).select("name email phone isActive partnerProfile");
  res.json({ success: true, profile: user });
}));

router.patch("/profile", requireRole("partner", "admin"), validate(z.object({
  name: z.string().min(2).max(80).optional(),
  phone: z.string().min(10).max(20).optional(),
  partnerProfile: z.object({
    photo: z.string().max(1500000).optional(),
    vehicleType: z.enum(["bike", "scooter", "bicycle"]).optional(),
    vehicleNumber: z.string().max(30).optional(),
    drivingLicence: z.string().max(1500000).optional(),
    vehicleDocument: z.string().max(1500000).optional(),
    identityDocument: z.string().max(1500000).optional(),
    bankAccountName: z.string().max(100).optional(),
    bankAccountNumber: z.string().max(40).optional(),
    bankIfsc: z.string().max(20).optional(),
    upiId: z.string().max(100).optional(),
    emergencyContactName: z.string().max(80).optional(),
    emergencyContactPhone: z.string().max(20).optional()
  }).optional()
})), asyncHandler(async (req, res) => {
  const { name, phone, partnerProfile } = req.body;
  const user = await User.findByIdAndUpdate(req.user._id, { ...(name ? { name } : {}), ...(phone ? { phone } : {}), ...(partnerProfile ? { $set: Object.fromEntries(Object.entries(partnerProfile).map(([key, value]) => [`partnerProfile.${key}`, value])) } : {}) }, { new: true, runValidators: true }).select("name email phone isActive partnerProfile");
  res.json({ success: true, profile: user });
}));

router.post("/shift", requireRole("partner", "admin"), requireVerifiedPartner, validate(z.object({ action: z.enum(["start", "pause", "resume", "end"]) })), asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  const profile = user.partnerProfile || {};
  const now = new Date();
  if (req.body.action === "start" || req.body.action === "resume") {
    profile.status = "online";
    profile.shiftStartedAt = profile.shiftStartedAt || now;
  } else if (req.body.action === "pause") {
    profile.status = "paused";
  } else {
    if (profile.shiftStartedAt) profile.totalShiftSeconds = (profile.totalShiftSeconds || 0) + Math.max(0, Math.round((now - profile.shiftStartedAt) / 1000));
    profile.status = "offline";
    profile.shiftStartedAt = null;
  }
  user.partnerProfile = profile;
  await user.save();
  await PartnerLocation.findOneAndUpdate({ partnerId: user._id }, { isAvailable: profile.status === "online", updatedAt: now }, { new: true });
  res.json({ success: true, profile: user.partnerProfile });
}));

router.get("/work", requireRole("partner", "admin"), requireVerifiedPartner, asyncHandler(async (req, res) => {
  const active = await Order.find({
    partnerId: req.user._id,
    status: { $in: ["ready_for_pickup", "picked_up", "out_for_delivery"] }
  }).sort({ createdAt: 1 }).populate("restaurantId", "name address location").populate("customerId", "name phone email");
  const available = await Order.find({ status: "ready_for_pickup", partnerId: null })
    .sort({ createdAt: 1 }).limit(30).populate("restaurantId", "name address location");
  const earnings = await Order.aggregate([
    { $match: { partnerId: req.user._id, status: "delivered" } },
    { $group: { _id: null, deliveries: { $sum: 1 }, total: { $sum: "$amountBreakup.deliveryFee" } } }
  ]);
  const history = await Order.find({ partnerId: req.user._id, status: { $in: ["delivered", "cancelled", "rejected"] } })
    .sort({ updatedAt: -1 }).limit(50).populate("restaurantId", "name address").populate("customerId", "name phone");
  const performance = await Order.aggregate([
    { $match: { partnerId: req.user._id } },
    { $group: { _id: null, accepted: { $sum: 1 }, delivered: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } }, distance: { $sum: { $ifNull: ["$distanceMeters", 0] } } } }
  ]);
  const profile = await User.findById(req.user._id).select("partnerProfile");
  const notifications = await Notification.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(20);
  const location = await PartnerLocation.findOne({ partnerId: req.user._id });
  res.json({ success: true, active, available, history, earnings: earnings[0] || { deliveries: 0, total: 0 }, performance: performance[0] || { accepted: 0, delivered: 0, distance: 0 }, profile: profile?.partnerProfile || {}, location, notifications });
}));

router.patch("/availability", requireRole("partner", "admin"), requireVerifiedPartner, validate(z.object({
  isAvailable: z.boolean()
})), asyncHandler(async (req, res) => {
  const location = await PartnerLocation.findOneAndUpdate(
    { partnerId: req.user._id },
    { isAvailable: req.body.isAvailable, updatedAt: new Date() },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  res.json({ success: true, location });
}));

router.post("/orders/:orderId/claim", requireRole("partner", "admin"), requireVerifiedPartner, asyncHandler(async (req, res) => {
  const order = await Order.findOneAndUpdate(
    { _id: req.params.orderId, status: "ready_for_pickup", partnerId: null },
    { partnerId: req.user._id },
    { new: true }
  ).populate("restaurantId", "name address location").populate("customerId", "name phone email");
  if (!order) throw new HttpError(409, "This delivery has already been claimed");
  await Notification.create({
    userId: req.user._id,
    type: "order",
    title: "Delivery accepted",
    message: `Order ${order.orderNumber} is now in your active deliveries.`
  });
  req.io.to(`order:${order._id}`).emit("order:assigned", order);
  req.io.to(`restaurant:${order.restaurantId._id}`).emit("order:assigned", order);
  res.json({ success: true, order });
}));

router.post("/orders/:orderId/reject", requireRole("partner", "admin"), requireVerifiedPartner, asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.orderId, status: "ready_for_pickup", partnerId: null });
  if (!order) throw new HttpError(409, "This delivery is no longer available");
  req.io.to(`restaurant:${order.restaurantId}`).emit("delivery:declined", { orderId: order._id, partnerId: req.user._id });
  res.json({ success: true });
}));

router.patch("/orders/:orderId/checkpoint", requireRole("partner", "admin"), requireVerifiedPartner, validate(z.object({
  checkpoint: z.enum(["arrived_pickup", "picked_up", "arrived_customer", "failed_delivery"]),
  note: z.string().max(500).optional(),
  proof: z.string().max(1500000).optional()
})), asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.orderId, partnerId: req.user._id });
  if (!order) throw new HttpError(404, "Delivery not found");
  order.deliveryMeta ||= {};
  const now = new Date();
  if (req.body.checkpoint === "arrived_pickup") order.deliveryMeta.pickupArrivedAt = now;
  if (req.body.checkpoint === "picked_up") {
    order.deliveryMeta.pickedUpAt = now;
    order.status = "picked_up";
  }
  if (req.body.checkpoint === "arrived_customer") order.deliveryMeta.customerArrivedAt = now;
  if (req.body.checkpoint === "failed_delivery") order.deliveryMeta.failedDeliveryReason = req.body.note || "Delivery could not be completed";
  if (req.body.note) order.deliveryMeta.pickupNote = req.body.note;
  if (req.body.proof) order.deliveryMeta.deliveryProof = req.body.proof;
  order.statusHistory.push({ status: order.status, changedBy: req.user._id, note: req.body.note || req.body.checkpoint });
  await order.save();
  req.io.to(`order:${order._id}`).emit("order:checkpoint", { order, checkpoint: req.body.checkpoint });
  res.json({ success: true, order });
}));

router.post("/location", requireRole("partner", "admin"), requireVerifiedPartner, validate(z.object({
  lng: z.number().gte(-180).lte(180),
  lat: z.number().gte(-90).lte(90),
  isAvailable: z.boolean().optional()
})), asyncHandler(async (req, res) => {
  const location = await PartnerLocation.findOneAndUpdate(
    { partnerId: req.user._id },
    { coords: { type: "Point", coordinates: [req.body.lng, req.body.lat] }, isAvailable: req.body.isAvailable ?? true, updatedAt: new Date() },
    { upsert: true, new: true, runValidators: true }
  );
  const activeOrders = await Order.find({ partnerId: req.user._id, status: { $in: ["picked_up", "out_for_delivery"] } }).select("_id");
  for (const order of activeOrders) req.io.to(`order:${order._id}`).emit("partner:location", { lat: req.body.lat, lng: req.body.lng, updatedAt: location.updatedAt });
  res.status(202).json({ success: true, location });
}));

router.get("/available", requireRole("restaurant", "admin"), validate(z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lng: z.coerce.number().gte(-180).lte(180),
  radius: z.coerce.number().positive().max(50000).default(10000)
}), "query"), asyncHandler(async (req, res) => {
  const { lat, lng, radius } = req.query;
  const locations = await PartnerLocation.find({
    isAvailable: true,
    coords: { $near: { $geometry: { type: "Point", coordinates: [lng, lat] }, $maxDistance: radius } }
  }).limit(20).populate("partnerId", "name phone");
  res.json({ success: true, partners: locations });
}));
export default router;
