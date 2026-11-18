import crypto from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { User } from "../models/User.js";
import { Restaurant } from "../models/Restaurant.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";
import { validate } from "../middleware/validate.js";
import { authLimiter } from "../middleware/rateLimiters.js";
import { requireAuth } from "../middleware/auth.js";
import { authCookieName, comparePassword, createToken, hashPassword, setAuthCookie } from "../services/authService.js";
import { env } from "../config/env.js";

const router = Router();
const credentials = z.object({
  name: z.string().min(2).max(80).optional(),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  phone: z.string().trim().min(10).max(20),
  role: z.enum(["customer", "restaurant", "partner"]).default("customer")
});
const loginCredentials = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(["customer", "restaurant", "partner", "admin"]).default("customer")
});
const googleCredentials = z.object({
  credential: z.string().min(20),
  role: z.enum(["customer", "restaurant", "partner"]).default("customer")
});
const address = z.object({
  label: z.string().min(1).max(40),
  line1: z.string().min(3).max(160),
  city: z.string().min(2).max(80),
  postalCode: z.string().max(12).optional(),
  coords: z.object({ type: z.literal("Point"), coordinates: z.array(z.number()).length(2) })
});

router.get("/google/config", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ success: true, clientId: env.GOOGLE_CLIENT_ID || null });
});

router.post("/register", authLimiter, validate(credentials), asyncHandler(async (req, res) => {
  const { name, email, password, phone, role } = req.body;
  const normalizedEmail = email.toLowerCase().trim();
  if (!name) throw new HttpError(400, "Name is required");
  if (await User.exists({ email: normalizedEmail, role })) throw new HttpError(409, "An account already exists for this email and role");

  const user = await User.create({ name, email: normalizedEmail, phone, role, passwordHash: await hashPassword(password) });
  if (role === "restaurant") {
    const slug = `${name}-${crypto.randomInt(100000, 999999)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const restaurant = await Restaurant.create({
      ownerId: user._id,
      name: `${name}'s Kitchen`,
      slug,
      address: "Add your restaurant address",
      location: { type: "Point", coordinates: [0, 0] }
    });
    user.restaurantId = restaurant._id;
    await user.save();
  }
  setAuthCookie(res, createToken(user._id, user.role), user.role);
  res.status(201).json({ success: true, user: user.toJSON() });
}));

router.post("/login", authLimiter, validate(loginCredentials), asyncHandler(async (req, res) => {
  const email = req.body.email.toLowerCase().trim();
  let user = await User.findOne({ email, role: req.body.role }).select("+passwordHash");
  if (!user && req.body.role !== "admin") {
    const existing = await User.findOne({ email }).select("+passwordHash");
    if (existing && await comparePassword(req.body.password, existing.passwordHash)) {
      user = await User.create({
        name: existing.name,
        email,
        phone: existing.phone,
        role: req.body.role,
        passwordHash: await hashPassword(req.body.password)
      });
      if (req.body.role === "restaurant") {
        const slug = `${user.name}-${crypto.randomInt(100000, 999999)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const restaurant = await Restaurant.create({
          ownerId: user._id,
          name: `${user.name}'s Kitchen`,
          slug,
          address: "Add your restaurant address",
          location: { type: "Point", coordinates: [0, 0] }
        });
        user.restaurantId = restaurant._id;
        await user.save();
      }
    }
  }
  if (!user || !(await comparePassword(req.body.password, user.passwordHash))) {
    throw new HttpError(401, "Invalid email or password for the selected app");
  }
  setAuthCookie(res, createToken(user._id, user.role), user.role);
  user.passwordHash = undefined;
  res.json({ success: true, user });
}));

router.post("/google", authLimiter, validate(googleCredentials), asyncHandler(async (req, res) => {
  let response;
  try {
    response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(req.body.credential)}`);
  } catch {
    throw new HttpError(503, "Google sign-in is temporarily unavailable");
  }
  if (!response.ok) throw new HttpError(401, "Google sign-in could not be verified");
  const profile = await response.json();
  if (!profile.email || ![true, "true"].includes(profile.email_verified)) throw new HttpError(401, "Google account is not verified");
  if (env.GOOGLE_CLIENT_ID && profile.aud !== env.GOOGLE_CLIENT_ID) throw new HttpError(401, "Google sign-in is not configured for this app");

  const email = profile.email.toLowerCase().trim();
  let user = await User.findOne({ email, role: req.body.role });
  if (!user) {
    try {
      user = await User.create({
        name: profile.name || email.split("@")[0],
        email,
        role: req.body.role,
        passwordHash: await hashPassword(`${crypto.randomUUID()}-${profile.sub}`)
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      user = await User.findOne({ email, role: req.body.role });
      if (!user) throw error;
    }
    if (req.body.role === "restaurant") {
      const slug = `${user.name}-${crypto.randomInt(100000, 999999)}`.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const restaurant = await Restaurant.create({
        ownerId: user._id,
        name: `${user.name}'s Kitchen`,
        slug,
        address: "Add your restaurant address",
        location: { type: "Point", coordinates: [0, 0] }
      });
      user.restaurantId = restaurant._id;
      await user.save();
    }
  } else if (user.role !== req.body.role && !(user.role === "admin")) {
    throw new HttpError(409, `This account is registered as ${user.role}`);
  }
  setAuthCookie(res, createToken(user._id, user.role), user.role);
  res.json({ success: true, user: user.toJSON() });
}));

router.post("/logout", (req, res) => {
  ["customer", "operations"].forEach((scope) => res.clearCookie(authCookieName(scope === "customer" ? "customer" : "partner")));
  res.clearCookie(env.COOKIE_NAME);
  res.json({ success: true });
});

router.get("/me", requireAuth, (req, res) => res.json({ success: true, user: req.user }));

router.patch("/me", requireAuth, validate(z.object({
  name: z.string().min(2).max(80).optional(),
  phone: z.string().trim().min(10).max(20).optional()
})), asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.user._id, req.body, { new: true, runValidators: true });
  res.json({ success: true, user });
}));

router.post("/me/addresses", requireAuth, validate(address), asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.user._id, { $push: { addresses: req.body } }, { new: true, runValidators: true });
  res.status(201).json({ success: true, user });
}));

router.delete("/me/addresses/:addressId", requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.user._id, { $pull: { addresses: { _id: req.params.addressId } } }, { new: true });
  res.json({ success: true, user });
}));
export default router;
