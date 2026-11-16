import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { env } from "./config/env.js";
import { User } from "./models/User.js";
import { Order } from "./models/Order.js";

function extractToken(handshake) {
  if (handshake.auth?.token) return handshake.auth.token;
  const cookie = handshake.headers.cookie;
  if (!cookie) return null;
  const cookieName = handshake.auth?.appRole === "customer"
    ? `${env.COOKIE_NAME}_customer`
    : handshake.auth?.appRole === "operations"
      ? `${env.COOKIE_NAME}_operations`
      : env.COOKIE_NAME;
  const prefix = `${cookieName}=`;
  const part = cookie.split(";").map((value) => value.trim()).find((value) => value.startsWith(prefix));
  return part ? decodeURIComponent(part.slice(prefix.length)) : null;
}

export function configureSocket(io) {
  io.use(async (socket, next) => {
    try {
      const token = extractToken(socket.handshake);
      if (!token) return next(new Error("Authentication required"));
      const payload = jwt.verify(token, env.JWT_SECRET);
      const user = await User.findById(payload.sub).select("role restaurantId isActive partnerProfile.verificationStatus");
      if (!user || !user.isActive) return next(new Error("Account is unavailable"));
      socket.user = {
        sub: user._id.toString(),
        role: user.role,
        restaurantId: user.restaurantId?.toString() ?? null,
        partnerVerified: user.partnerProfile?.verificationStatus === "verified"
      };
      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const { sub, role, restaurantId, partnerVerified } = socket.user;
    if (role !== "partner" || partnerVerified) socket.join(`user:${sub}`);

    socket.on("order:join", async (orderId) => {
      if (!mongoose.isValidObjectId(orderId)) return;
      try {
        const order = await Order.findById(orderId).select("customerId restaurantId partnerId");
        if (!order) return;
        const allowed = role === "admin"
          || order.customerId.toString() === sub
          || (role === "partner" && partnerVerified && order.partnerId?.toString() === sub)
          || (restaurantId && order.restaurantId.toString() === restaurantId);
        if (allowed) socket.join(`order:${order._id}`);
      } catch (error) {
        console.error("Socket order:join failed", error);
      }
    });

    socket.on("restaurant:join", (restaurantIdParam) => {
      if (!mongoose.isValidObjectId(restaurantIdParam)) return;
      if (role === "admin" || restaurantIdParam.toString() === restaurantId) {
        socket.join(`restaurant:${restaurantIdParam}`);
      }
    });

    socket.on("partner:join", (partnerId) => {
      if (role === "partner" && partnerVerified && partnerId === sub) socket.join(`partner:${partnerId}`);
    });
  });
}
