import express from "express";
import cookieParser from "cookie-parser";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import authRoutes from "./routes/auth.js";
import restaurantRoutes from "./routes/restaurants.js";
import cartRoutes from "./routes/cart.js";
import orderRoutes from "./routes/orders.js";
import partnerRoutes from "./routes/partners.js";
import supportRoutes from "./routes/support.js";
import notificationRoutes from "./routes/notifications.js";
import adminRoutes from "./routes/admin.js";
import paymentRoutes from "./routes/payments.js";
import { errorHandler } from "./middleware/errorHandler.js";

export function createApp(io) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: [env.CLIENT_URL, env.OPERATIONS_URL], credentials: true }));
  app.use(cookieParser());
  app.use(morgan(env.NODE_ENV === "production" ? "combined" : "dev"));
  app.use((req, res, next) => { req.io = io; next(); });
  // Razorpay signs the raw webhook body, so this route must see it before JSON parsing.
  app.use("/api/payments", paymentRoutes);
  app.use(express.json({ limit: "1mb" }));
  app.get("/health", (req, res) => res.json({ success: true, service: "food-delivery-api", timestamp: new Date().toISOString() }));
  app.use("/api/auth", authRoutes);
  app.use("/api/restaurants", restaurantRoutes);
  app.use("/api/cart", cartRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/partners", partnerRoutes);
  app.use("/api/support", supportRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/admin", adminRoutes);
  app.use((req, res) => res.status(404).json({ success: false, message: "Route not found" }));
  app.use(errorHandler);
  return app;
}
