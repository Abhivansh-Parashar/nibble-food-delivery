import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export async function hashPassword(password) {
  return bcrypt.hash(password, 12);
}

export async function comparePassword(password, hash) {
  return bcrypt.compare(password, hash);
}

export function createToken(userId, role) {
  return jwt.sign({ sub: userId.toString(), role }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });
}

export function authCookieName(role) {
  return `${env.COOKIE_NAME}_${role === "customer" ? "customer" : "operations"}`;
}

export function setAuthCookie(res, token, role) {
  res.cookie(authCookieName(role), token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
}
