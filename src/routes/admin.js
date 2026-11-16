import { Router } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { Order } from "../models/Order.js";
import { PartnerLocation } from "../models/PartnerLocation.js";
import { Restaurant } from "../models/Restaurant.js";
import { User } from "../models/User.js";

const router = Router();
router.use(requireAuth, requireRole("admin"));

router.get("/overview", asyncHandler(async (_req, res) => {
  const [customers, restaurantOwners, partners, pendingPartners, restaurants, orders, activeOrders, users, restaurantList, orderList] = await Promise.all([
    User.countDocuments({ role: "customer" }),
    User.countDocuments({ role: "restaurant" }),
    User.countDocuments({ role: "partner" }),
    User.countDocuments({ role: "partner", "partnerProfile.verificationStatus": "pending" }),
    Restaurant.countDocuments(),
    Order.countDocuments(),
    Order.countDocuments({ status: { $in: ["placed", "accepted", "preparing", "ready_for_pickup", "picked_up", "out_for_delivery"] } }),
    User.find({ role: { $in: ["customer", "restaurant", "partner"] } })
      .select("name email phone role isActive partnerProfile.verificationStatus")
      .sort({ createdAt: -1 }).limit(100).lean(),
    Restaurant.find().select("name address isOpen ownerId")
      .populate("ownerId", "name email").sort({ name: 1 }).limit(100).lean(),
    Order.find().select("orderNumber status paymentMode paymentStatus amountBreakup createdAt")
      .populate("customerId", "name email")
      .populate("restaurantId", "name")
      .populate("partnerId", "name")
      .sort({ createdAt: -1 }).limit(50).lean()
  ]);
  res.json({
    success: true,
    summary: { customers, restaurantOwners, partners, pendingPartners, restaurants, orders, activeOrders },
    users,
    restaurants: restaurantList,
    orders: orderList
  });
}));

router.patch("/partners/:partnerId/verification", validate(z.object({
  partnerId: z.string().regex(/^[a-f\d]{24}$/i)
}), "params"), validate(z.object({
  status: z.enum(["verified", "rejected"])
})), asyncHandler(async (req, res) => {
  const { partnerId } = req.params;
  const { status } = req.body;
  if (status === "rejected") {
    const activeDelivery = await Order.exists({
      partnerId,
      status: { $in: ["ready_for_pickup", "picked_up", "out_for_delivery"] }
    });
    if (activeDelivery) throw new HttpError(409, "This partner has an active delivery and cannot be rejected yet.");
  }
  const partner = await User.findOneAndUpdate(
    { _id: partnerId, role: "partner" },
    {
      $set: {
        "partnerProfile.verificationStatus": status,
        ...(status === "rejected" ? { "partnerProfile.status": "offline", "partnerProfile.shiftStartedAt": null } : {})
      }
    },
    { new: true, runValidators: true }
  ).select("name email partnerProfile.verificationStatus partnerProfile.status");
  if (!partner) throw new HttpError(404, "Delivery partner not found");
  if (status === "rejected") {
    await PartnerLocation.updateOne({ partnerId }, { $set: { isAvailable: false } });
  }
  req.io.to(`user:${partnerId}`).emit("partner:verification", { status });
  res.json({ success: true, partner });
}));

export default router;
