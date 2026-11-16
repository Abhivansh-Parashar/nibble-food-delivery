import { Router } from "express";
import { z } from "zod";
import { Restaurant } from "../models/Restaurant.js";
import { MenuItem } from "../models/MenuItem.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { Order } from "../models/Order.js";

const router = Router();
const nearbyQuery = z.object({
  lat: z.coerce.number().gte(-90).lte(90),
  lng: z.coerce.number().gte(-180).lte(180),
  radius: z.coerce.number().positive().max(50000).default(5000),
  cuisine: z.string().optional(),
  isVeg: z.coerce.boolean().optional(),
  minRating: z.coerce.number().min(0).max(5).optional()
});

router.get("/nearby", validate(nearbyQuery, "query"), asyncHandler(async (req, res) => {
  const { lat, lng, radius, cuisine, minRating } = req.query;
  const filter = {
    location: { $near: { $geometry: { type: "Point", coordinates: [lng, lat] }, $maxDistance: radius } },
    ...(cuisine ? { cuisines: cuisine } : {}),
    ...(minRating !== undefined ? { rating: { $gte: minRating } } : {})
  };
  const restaurants = await Restaurant.find(filter).limit(50);
  res.json({ success: true, restaurants });
}));

router.get("/all", asyncHandler(async (req, res) => {
  const search = typeof req.query.search === "string" ? req.query.search.trim().slice(0, 80) : "";
  const category = typeof req.query.category === "string" ? req.query.category.trim().slice(0, 60) : "";
  const filters = [];
  const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  if (search) {
    const expression = new RegExp(escapeRegex(search), "i");
    const menuRestaurants = await MenuItem.distinct("restaurantId", { name: expression, isAvailable: true });
    filters.push({ $or: [{ name: expression }, { cuisines: expression }, { address: expression }, { _id: { $in: menuRestaurants } }] });
  }
  if (category && category !== "All") {
    const expression = new RegExp(escapeRegex(category), "i");
    const menuRestaurants = await MenuItem.distinct("restaurantId", { category: expression, isAvailable: true });
    filters.push({ $or: [{ cuisines: category }, { _id: { $in: menuRestaurants } }] });
  }

  const restaurants = await Restaurant.find(filters.length ? { $and: filters } : {}).sort({ rating: -1, name: 1 });
  res.json({ success: true, restaurants });
}));

router.use("/manage", requireAuth, requireRole("restaurant", "admin"));

router.get("/manage", asyncHandler(async (req, res) => {
  const restaurant = req.user.role === "admin"
    ? await Restaurant.findById(req.query.restaurantId)
    : await Restaurant.findOne({ ownerId: req.user._id });
  if (!restaurant) throw new HttpError(404, "Restaurant profile not found");
  res.json({ success: true, restaurant });
}));

router.patch("/manage", validate(z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional(),
  address: z.string().min(5).max(200).optional(),
  location: z.object({
    type: z.literal("Point"),
    coordinates: z.tuple([
      z.number().min(-180).max(180),
      z.number().min(-90).max(90)
    ])
  }).optional(),
  cuisines: z.array(z.string().min(2).max(40)).max(12).optional(),
  coverImage: z.string().max(1500000).refine((value) => value === "" || /^https?:\/\//.test(value) || /^data:image\//.test(value), "Use an image URL or image file").optional(),
  isOpen: z.boolean().optional(),
  prepTimeMins: z.number().int().min(1).max(180).optional(),
  deliveryFee: z.number().min(0).max(1000).optional()
})), asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOneAndUpdate(
    { ownerId: req.user._id },
    req.body,
    { new: true, runValidators: true }
  );
  if (!restaurant) throw new HttpError(404, "Restaurant profile not found");
  res.json({ success: true, restaurant });
}));

router.get("/manage/menu", asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ ownerId: req.user._id }).select("_id");
  if (!restaurant) throw new HttpError(404, "Restaurant profile not found");
  const menu = await MenuItem.find({ restaurantId: restaurant._id }).sort({ category: 1, name: 1 });
  res.json({ success: true, menu });
}));

router.post("/manage/menu", validate(z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(500).optional(),
  price: z.number().min(0).max(100000),
  category: z.string().min(2).max(60),
  image: z.string().max(1500000).refine((value) => value === "" || /^https?:\/\//.test(value) || /^data:image\//.test(value), "Use an image URL or image file").optional(),
  isVeg: z.boolean().default(true),
  isAvailable: z.boolean().default(true)
})), asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ ownerId: req.user._id }).select("_id");
  if (!restaurant) throw new HttpError(404, "Restaurant profile not found");
  const menuItem = await MenuItem.create({ ...req.body, restaurantId: restaurant._id });
  res.status(201).json({ success: true, menuItem });
}));

router.patch("/manage/menu/:itemId", validate(z.object({
  name: z.string().min(2).max(100).optional(),
  description: z.string().max(500).optional(),
  price: z.number().min(0).max(100000).optional(),
  category: z.string().min(2).max(60).optional(),
  image: z.string().max(1500000).refine((value) => value === "" || /^https?:\/\//.test(value) || /^data:image\//.test(value), "Use an image URL or image file").optional(),
  isVeg: z.boolean().optional(),
  isAvailable: z.boolean().optional()
})), asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ ownerId: req.user._id }).select("_id");
  const menuItem = await MenuItem.findOneAndUpdate(
    { _id: req.params.itemId, restaurantId: restaurant?._id },
    req.body,
    { new: true, runValidators: true }
  );
  if (!menuItem) throw new HttpError(404, "Menu item not found");
  res.json({ success: true, menuItem });
}));

router.delete("/manage/menu/:itemId", asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ ownerId: req.user._id }).select("_id");
  const result = await MenuItem.deleteOne({ _id: req.params.itemId, restaurantId: restaurant?._id });
  if (!result.deletedCount) throw new HttpError(404, "Menu item not found");
  res.json({ success: true });
}));

router.get("/manage/analytics", asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findOne({ ownerId: req.user._id }).select("_id");
  if (!restaurant) throw new HttpError(404, "Restaurant profile not found");
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [summary, daily] = await Promise.all([
    Order.aggregate([
      { $match: { restaurantId: restaurant._id, createdAt: { $gte: since } } },
      { $group: { _id: null, orders: { $sum: 1 }, revenue: { $sum: "$amountBreakup.grandTotal" }, averageOrder: { $avg: "$amountBreakup.grandTotal" } } }
    ]),
    Order.aggregate([
      { $match: { restaurantId: restaurant._id, createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, orders: { $sum: 1 }, revenue: { $sum: "$amountBreakup.grandTotal" } } },
      { $sort: { _id: 1 } }
    ])
  ]);
  res.json({ success: true, summary: summary[0] || { orders: 0, revenue: 0, averageOrder: 0 }, daily });
}));

router.get("/:id", asyncHandler(async (req, res) => {
  const restaurant = await Restaurant.findById(req.params.id);
  if (!restaurant) throw new HttpError(404, "Restaurant not found");
  const menu = await MenuItem.find({ restaurantId: restaurant._id }).sort({ category: 1, name: 1 });
  res.json({ success: true, restaurant, menu });
}));

router.get("/:id/menu", asyncHandler(async (req, res) => {
  const menu = await MenuItem.find({ restaurantId: req.params.id }).sort({ category: 1, name: 1 });
  res.json({ success: true, menu });
}));

export default router;
