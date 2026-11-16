import "dotenv/config";
import mongoose from "mongoose";
import { connectDatabase } from "./config/db.js";
import { User } from "./models/User.js";
import { hashPassword } from "./services/authService.js";

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME?.trim() || "Nibble Administrator";

if (!email || !password || password.length < 12) {
  throw new Error("Set ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters.");
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error("ADMIN_EMAIL must be a valid email address.");
}

await connectDatabase();
try {
  if (await User.exists({ email })) {
    throw new Error("An account already uses ADMIN_EMAIL. Choose a new address; this command never changes existing accounts.");
  }
  await User.create({ name, email, role: "admin", passwordHash: await hashPassword(password) });
  console.log(`Administrator account created for ${email}.`);
} finally {
  await mongoose.disconnect();
}
