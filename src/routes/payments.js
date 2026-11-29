import crypto from "node:crypto";
import express, { Router } from "express";
import { env } from "../config/env.js";
import { Order } from "../models/Order.js";
import { WebhookEvent } from "../models/WebhookEvent.js";
import { amountInPaise, markOrderPaid, razorpayDescription } from "../services/razorpayPayments.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { HttpError } from "../utils/httpError.js";

const router = Router();

async function orderForEvent({ payment, qrCode }) {
  if (qrCode?.id) {
    const order = await Order.findOne({ razorpayQrCodeId: qrCode.id });
    if (order) return order;
  }
  if (payment?.order_id) return Order.findOne({ razorpayOrderId: payment.order_id });
  return null;
}

async function processEvent(event, io) {
  const payment = event.payload?.payment?.entity;
  const qrCode = event.payload?.qr_code?.entity;
  if (!payment) return;

  const order = await orderForEvent({ payment, qrCode });
  if (!order) {
    console.warn(`Razorpay webhook ${event.event} for payment ${payment.id} does not match a Nibble order`);
    return;
  }

  if (event.event === "payment.failed") {
    // The QR stays payable so the customer can retry; the order is not touched.
    console.warn(`Razorpay payment ${payment.id} failed for order ${order.orderNumber}`);
    return;
  }
  if (!["qr_code.credited", "payment.captured", "order.paid"].includes(event.event)) return;

  if (payment.status !== "captured") {
    console.warn(`Razorpay webhook ${event.event}: payment ${payment.id} is ${payment.status}, not captured`);
    return;
  }
  if (payment.currency !== "INR" || payment.amount !== amountInPaise(order)) {
    console.warn(`Razorpay payment ${payment.id} does not match order ${order.orderNumber} amount`);
    return;
  }

  const updated = await markOrderPaid(order._id, { paymentId: payment.id, qrCodeId: qrCode?.id });
  if (updated) {
    io?.to(`order:${order._id}`).emit("order:payment", { paymentStatus: "paid", paymentId: payment.id });
  }
}

router.post("/webhook", express.raw({ type: "*/*", limit: "1mb" }), asyncHandler(async (req, res) => {
  const secret = env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) throw new HttpError(503, "Razorpay webhook verification is not configured");

  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body ?? {}));
  const signature = req.get("x-razorpay-signature");
  const expected = Buffer.from(crypto.createHmac("sha256", secret).update(rawBody).digest("hex"), "utf8");
  const provided = Buffer.from(String(signature ?? ""), "utf8");
  if (!signature || provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) {
    throw new HttpError(400, "Invalid Razorpay webhook signature");
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString("utf8"));
  } catch {
    throw new HttpError(400, "Invalid Razorpay webhook payload");
  }

  const eventId = req.get("x-razorpay-event-id")
    || event?.event_id
    || (event?.payload?.payment?.entity?.id ? `${event.event}:${event.payload.payment.entity.id}` : null);

  let claimed = null;
  if (eventId) {
    try {
      claimed = await WebhookEvent.create({ eventId, event: event.event });
    } catch (error) {
      if (error.code === 11000) return res.json({ success: true, duplicate: true });
      throw error;
    }
  }

  try {
    await processEvent(event, req.io);
  } catch (error) {
    // Let Razorpay retry an event that could not be processed.
    if (claimed) {
      try { await WebhookEvent.deleteOne({ _id: claimed._id }).exec(); } catch { /* retryable anyway */ }
    }
    console.warn(`Could not process Razorpay webhook ${eventId ?? event.event}: ${razorpayDescription(error)}`);
    throw error;
  }

  res.json({ success: true });
}));

export default router;
