import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { HttpError } from "../utils/httpError.js";
import { authCookieName } from "../services/authService.js";

export async function requireAuth(req, res, next) {
  try {
    const bearer = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7)
      : null;
    const appRole = req.headers["x-app-role"];
    const scopedCookie = appRole === "customer"
      ? req.cookies[authCookieName("customer")]
      : appRole === "operations"
        ? req.cookies[authCookieName("partner")]
        : req.cookies[env.COOKIE_NAME];
    const token = scopedCookie || bearer;
    if (!token) throw new HttpError(401, "Authentication required");

    const payload = jwt.verify(token, env.JWT_SECRET);
    const user = await User.findById(payload.sub).select("-passwordHash");
    if (!user || !user.isActive) throw new HttpError(401, "Account is unavailable");
    req.user = user;
    next();
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(401, "Invalid or expired token"));
  }
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new HttpError(403, "You do not have permission for this action"));
  }
  next();
};

export function requireVerifiedPartner(req, res, next) {
  if (req.user?.role === "partner" && req.user.partnerProfile?.verificationStatus !== "verified") {
    return next(new HttpError(403, "Partner account verification is required"));
  }
  next();
}
