import { Router } from "express";
import { z } from "zod";
import { SupportTicket } from "../models/SupportTicket.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();
router.use(requireAuth);

router.get("/", asyncHandler(async (req, res) => {
  const tickets = await SupportTicket.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(50);
  res.json({ success: true, tickets });
}));

router.post("/", validate(z.object({
  orderId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  category: z.enum(["order", "payment", "safety", "account", "other"]),
  message: z.string().min(5).max(1000)
})), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.create({ ...req.body, userId: req.user._id });
  req.io.to("support:admin").emit("support:new", ticket);
  res.status(201).json({ success: true, ticket });
}));

export default router;
