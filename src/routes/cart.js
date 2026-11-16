import { Router } from "express";
import { z } from "zod";
import { Cart } from "../models/Cart.js";
import { MenuItem } from "../models/MenuItem.js";
import { Restaurant } from "../models/Restaurant.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = Router();
router.use(requireAuth);
const itemSchema = z.object({
  menuItemId: z.string(),
  quantity: z.number().int().positive().max(20),
  addOns: z.array(z.object({ name: z.string(), price: z.number().nonnegative() })).default([])
});

router.put("/", validate(z.object({ restaurantId: z.string(), items: z.array(itemSchema).min(1) })), asyncHandler(async (req, res) => {
  const { restaurantId, items } = req.body;
  const uniqueIds = new Set(items.map((item) => item.menuItemId));
  if (uniqueIds.size !== items.length) throw new HttpError(400, "Cart contains duplicate menu items");
  if (!await Restaurant.exists({ _id: restaurantId })) throw new HttpError(404, "Restaurant not found");
  const menuItems = await MenuItem.find({ _id: { $in: [...uniqueIds] }, restaurantId, isAvailable: true });
  const menuById = new Map(menuItems.map((menuItem) => [menuItem._id.toString(), menuItem]));

  const normalizedItems = items.map((item) => {
    const menuItem = menuById.get(item.menuItemId);
    if (!menuItem) throw new HttpError(400, `"${item.menuItemId}" is unavailable or does not belong to this restaurant`);
    const addOns = (item.addOns ?? []).map((selected) => {
      const known = (menuItem.addOns ?? []).find((addOn) => addOn.name === selected.name);
      if (!known) throw new HttpError(400, `"${selected.name}" is not a valid add-on for ${menuItem.name}`);
      return { name: known.name, price: known.price };
    });
    return { menuItemId: menuItem._id, name: menuItem.name, quantity: item.quantity, unitPrice: menuItem.price, addOns };
  });
  const cart = await Cart.findOneAndUpdate(
    { customerId: req.user._id },
    { customerId: req.user._id, restaurantId, items: normalizedItems },
    { upsert: true, new: true, runValidators: true }
  ).populate("restaurantId");
  res.json({ success: true, cart });
}));

router.get("/", asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ customerId: req.user._id }).populate("restaurantId");
  res.json({ success: true, cart });
}));

router.delete("/", asyncHandler(async (req, res) => {
  await Cart.deleteOne({ customerId: req.user._id });
  res.json({ success: true });
}));
export default router;
